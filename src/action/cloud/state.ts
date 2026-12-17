/* R2 holds Terraform state and native S3 lockfiles; credentials remain in child environment memory. */
import { createHash, createHmac } from "node:crypto"
import { existsSync, readFileSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import type { site_config } from "../../../shared/config.ts"

const sha = (value: string) => createHash("sha256").update(value).digest("hex")
const hmac = (key: string | Buffer, value: string) => createHmac("sha256", key).update(value).digest()
export function s3_headers(url: URL, key: string, secret: string, now = new Date()): Headers {
    const date = now.toISOString().replace(/[:-]|\.\d{3}/g, ""), day = date.slice(0, 8), scope = `${day}/auto/s3/aws4_request`, payload = sha("")
    const names = "host;x-amz-content-sha256;x-amz-date"
    const canonical = `GET\n${url.pathname}\n\nhost:${url.host}\nx-amz-content-sha256:${payload}\nx-amz-date:${date}\n\n${names}\n${payload}`
    const signing = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), "auto"), "s3"), "aws4_request")
    const signature = createHmac("sha256", signing).update(`AWS4-HMAC-SHA256\n${date}\n${scope}\n${sha(canonical)}`).digest("hex")
    return new Headers({ "x-amz-date": date, "x-amz-content-sha256": payload, authorization: `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${names}, Signature=${signature}` })
}

type State = { lineage: string, serial: number, resources: unknown[], outputs?: unknown }
export type Remote_State = { root: string, account: string, bucket: string, key: string, token: string, access: string, secret: string, exists: boolean, mode: "remote" | "new" | "migrate", plan: boolean, migration?: { lineage: string, serial: number, fingerprint: string }, completed_migration?: { fingerprint: string } }
function state(value: unknown): State {
    const data = value as State
    if (!data || typeof data.lineage !== "string" || !data.lineage || !Number.isSafeInteger(data.serial) || data.serial < 0 || !Array.isArray(data.resources)) throw new Error("Invalid Terraform state; restore its original before deployment")
    return data
}
function canonical(value: unknown): string {
    return JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item)
}
async function bounded_json(response: Response): Promise<unknown> {
    const reader = response.body?.getReader()
    if (!reader) throw new Error("Terraform state response is empty")
    let text = "", size = 0
    const decoder = new TextDecoder()
    try {
        for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 32 * 1024 * 1024) throw new Error("Terraform state exceeds its 32 MiB read limit"); text += decoder.decode(part.value, { stream: true }) }
        return JSON.parse(text + decoder.decode())
    } finally { await reader.cancel() }
}

export async function inspect_state(root: string, config: site_config, env: NodeJS.ProcessEnv, options: { plan: boolean, deployed: boolean, recover?: boolean }, request: typeof fetch = fetch): Promise<Remote_State> {
    const account = env.CLOUDFLARE_ACCOUNT_ID || env.TF_VAR_account_id || "", token = env.CLOUDFLARE_API_TOKEN || ""
    const access = env.R2_ACCESS_KEY_ID || env.TF_VAR_r2_access_key_id || "", secret = env.R2_SECRET_ACCESS_KEY || env.TF_VAR_r2_secret_access_key || ""
    const bucket = env.JAZU_TF_STATE_BUCKET || `jazu-state-${sha(`${account}/${new URL(config.base_url).hostname}`).slice(0, 20)}`
    const key = `${config.deploy.worker_name}/terraform.tfstate`
    if (!/^[a-f0-9]{32}$/i.test(account) || !token || !access || !secret) throw new Error("Remote Terraform state requires verified account and R2 credentials")
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) || !/^[a-zA-Z0-9_-]+\/terraform\.tfstate$/.test(key)) throw new Error("Invalid Terraform state bucket or key")
    if (bucket === (env.TF_VAR_assets_bucket_name || env.JAZU_ASSETS_BUCKET || "jazu-assets")) throw new Error("Terraform state cannot share the published assets bucket")
    const headers = { authorization: `Bearer ${token}` }
    const inspected = await request(`https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}`, { headers, redirect: "error", signal: AbortSignal.timeout(15000) })
    await inspected.arrayBuffer()
    if (!inspected.ok && inspected.status !== 404) throw new Error(`Cannot inspect Terraform state bucket (${inspected.status}); no state changed`)
    let remote: State | undefined
    if (inspected.ok) {
        const url = new URL(`https://${account}.r2.cloudflarestorage.com/${bucket}/${key}`)
        const response = await request(url, { headers: s3_headers(url, access, secret), redirect: "error", signal: AbortSignal.timeout(15000) })
        if (response.ok) remote = state(await bounded_json(response))
        else { await response.arrayBuffer(); if (response.status !== 404) throw new Error(`Cannot inspect remote Terraform state (${response.status}); no state changed`) }
    }
    const directory = join(root, ".cache/cloud/source/cloud/infra"), local_file = join(directory, "terraform.tfstate"), metadata = join(directory, ".terraform/terraform.tfstate")
    const local = existsSync(local_file) ? state(JSON.parse(readFileSync(local_file, "utf8"))) : undefined
    const marker = join(directory, "jazu_state_migration.json")
    const pending = existsSync(marker) ? JSON.parse(readFileSync(marker, "utf8")) : null
    const pending_matches = local && pending?.bucket === bucket && pending?.key === key && pending.migration?.fingerprint === sha(canonical(local))
    const completed = remote && local && pending_matches && canonical({ resources: remote.resources, outputs: remote.outputs }) === canonical({ resources: local.resources, outputs: local.outputs })
    if (remote && local && !completed) {
        if (remote.lineage !== local.lineage || remote.serial < local.serial || remote.serial === local.serial && canonical({ resources: remote.resources, outputs: remote.outputs }) !== canonical({ resources: local.resources, outputs: local.outputs })) throw new Error("Local and remote Terraform states conflict; reconcile their lineage and serial before deployment. Neither was overwritten.")
    }
    const migration = local && !remote ? { lineage: local.lineage, serial: local.serial, fingerprint: sha(canonical(local)) } : undefined
    const resumable = migration && pending?.bucket === bucket && pending?.key === key && canonical(pending.migration) === canonical(migration)
    if (!remote && (existsSync(metadata) && JSON.parse(readFileSync(metadata, "utf8")).backend?.type === "s3" && !resumable || !local && options.deployed && !options.recover)) throw new Error("An existing deployment has no recoverable Terraform state; run cloud recover --dry_run to inspect recovery, then cloud recover to import existing resources without deploying")
    return { root, account, bucket, key, token, access, secret, exists: inspected.ok, mode: remote ? "remote" : local ? "migrate" : "new", plan: options.plan, ...(migration ? { migration } : {}), ...(completed ? { completed_migration: { fingerprint: sha(canonical(local!)) } } : {}) }
}

export async function activate_state(info: Remote_State, request: typeof fetch = fetch): Promise<{ init: string[], env: NodeJS.ProcessEnv, migrate?: string }> {
    const directory = join(info.root, ".cache/cloud/source/cloud/infra"), backend = join(directory, "jazu_backend.tf.json"), imports = join(directory, "jazu_state_import.tf")
    const env: NodeJS.ProcessEnv = { AWS_ACCESS_KEY_ID: info.access, AWS_SECRET_ACCESS_KEY: info.secret, AWS_REGION: "auto", AWS_EC2_METADATA_DISABLED: "true", TF_VAR_state_bucket_name: info.bucket }
    mkdirSync(directory, { recursive: true })
    // A fresh/migrating read-only plan uses its original local state. It never creates a bucket or migrates state.
    const remote = !info.plan || info.mode === "remote"
    let exists = info.exists
    if (!exists && !info.plan) {
        const response = await request(`https://api.cloudflare.com/client/v4/accounts/${info.account}/r2/buckets`, { method: "POST", headers: { authorization: `Bearer ${info.token}`, "content-type": "application/json" }, body: JSON.stringify({ name: info.bucket }), redirect: "error", signal: AbortSignal.timeout(15000) })
        if (!response.ok && response.status !== 409) throw new Error(`Cannot bootstrap Terraform state bucket (${response.status}); existing state was preserved`)
        exists = true
    }
    if (remote) {
        const config = { bucket: info.bucket, key: info.key, region: "auto", endpoints: { s3: `https://${info.account}.r2.cloudflarestorage.com` }, skip_credentials_validation: true, skip_metadata_api_check: true, skip_region_validation: true, skip_requesting_account_id: true, skip_s3_checksum: true, use_path_style: true, use_lockfile: true }
        writeFileSync(backend, JSON.stringify({ terraform: { backend: { s3: config } } }, null, 2))
    } else if (existsSync(backend)) unlinkSync(backend)
    if (exists) writeFileSync(imports, `import {\n  to = cloudflare_r2_bucket.state[0]\n  id = ${JSON.stringify(`${info.account}/${info.bucket}/default`)}\n}\n`)
    else if (existsSync(imports)) unlinkSync(imports)
    if (!info.plan && info.migration) writeFileSync(join(directory, "jazu_state_migration.json"), JSON.stringify({ bucket: info.bucket, key: info.key, migration: info.migration }))
    return { init: ["init", "-reconfigure", "-input=false"], env, ...(!info.plan && info.mode === "migrate" ? { migrate: join(directory, "terraform.tfstate") } : {}) }
}

export type State_Command = (args: string[], env: NodeJS.ProcessEnv, capture?: boolean, directory?: string) => string | void

function preserve_local_state(directory: string): string | undefined {
    const file = join(directory, "terraform.tfstate")
    if (!existsSync(file)) return undefined
    const bytes = readFileSync(file), snapshot = join(directory, `terraform.tfstate.before-remote-${sha(bytes.toString("utf8")).slice(0, 20)}`)
    state(JSON.parse(bytes.toString("utf8")))
    if (existsSync(snapshot)) {
        if (!readFileSync(snapshot).equals(bytes)) throw new Error("The state migration backup conflicts with local state; neither was overwritten")
    } else writeFileSync(snapshot, bytes, { mode: 0o600, flag: "wx" })
    return snapshot
}

async function verify_remote_state(info: Remote_State, request: typeof fetch, optional = false): Promise<State | undefined> {
    const url = new URL(`https://${info.account}.r2.cloudflarestorage.com/${info.bucket}/${info.key}`)
    const response = await request(url, { headers: s3_headers(url, info.access, info.secret), redirect: "error", signal: AbortSignal.timeout(15000) })
    if (!response.ok) { await response.arrayBuffer(); if (optional && response.status === 404) return undefined; throw new Error(`Cannot verify backed-up Terraform state (${response.status}); local state and migration record were retained`) }
    return state(await bounded_json(response))
}

/* An empty, backend-only directory avoids Terraform's interactive local-to-S3 copy prompt.
 * The checked state push remains locked and never uses -force or -force-copy. */
export async function connect_state(info: Remote_State, command: State_Command, request: typeof fetch = fetch): Promise<NodeJS.ProcessEnv> {
    const backend = await activate_state(info, request)
    const directory = join(info.root, ".cache/cloud/source/cloud/infra"), local = join(directory, "terraform.tfstate")
    let remote: State | undefined
    let transferred: string | undefined
    if (backend.migrate) {
        const original = state(JSON.parse(readFileSync(backend.migrate, "utf8")))
        if (sha(canonical(original)) !== info.migration?.fingerprint) throw new Error("Local Terraform state changed after inspection; migration stopped before upload")
        const snapshot = preserve_local_state(directory)!
        const staging = join(info.root, ".cache/cloud/backend-migration")
        mkdirSync(staging, { recursive: true })
        if (existsSync(join(staging, "terraform.tfstate"))) throw new Error("Backend migration directory unexpectedly contains local state; inspect it before retrying")
        writeFileSync(join(staging, "jazu_backend.tf.json"), readFileSync(join(directory, "jazu_backend.tf.json")))
        command(backend.init, backend.env, false, staging)
        const target = await verify_remote_state(info, request, true)
        const same_contents = (value: State) => canonical({ resources: value.resources, outputs: value.outputs }) === canonical({ resources: original.resources, outputs: original.outputs })
        if (target && (target.resources.length || Object.keys(target.outputs ?? {}).length) && !same_contents(target)) throw new Error("The remote state changed before migration; local state was retained and no upload was forced")
        if (!target || !same_contents(target)) command(["state", "push", "-lock=true", snapshot], backend.env, true, staging)
        remote = await verify_remote_state(info, request)
        // S3 may initialize an empty state with its own lineage and serial before state push.
        if (!remote || !same_contents(remote) || (remote.lineage !== original.lineage && remote.lineage !== target?.lineage) || remote.serial < (remote.lineage === original.lineage ? original.serial : target?.serial ?? 0)) throw new Error("Uploaded Terraform state verification failed; original state and migration record were retained")
        transferred = sha(canonical(original))
    } else if (info.mode === "remote" && existsSync(local)) remote = await verify_remote_state(info, request)
    if (remote && existsSync(local)) {
        const current = state(JSON.parse(readFileSync(local, "utf8")))
        const expected = transferred || info.completed_migration?.fingerprint
        if (expected ? sha(canonical(current)) !== expected || canonical({ resources: current.resources, outputs: current.outputs }) !== canonical({ resources: remote.resources, outputs: remote.outputs }) : current.lineage !== remote.lineage || current.serial > remote.serial || current.serial === remote.serial && canonical({ resources: current.resources, outputs: current.outputs }) !== canonical({ resources: remote.resources, outputs: remote.outputs })) throw new Error("Local state changed during backend connection; its original was retained")
        preserve_local_state(directory)
        // Retire the default local filename only after its backup and the remote copy are verified.
        unlinkSync(local)
    }
    command(backend.init, backend.env)
    if (!info.plan) finish_state_migration(info.root)
    return backend.env
}

export function finish_state_migration(root: string): void {
    const marker = join(root, ".cache/cloud/source/cloud/infra/jazu_state_migration.json")
    if (existsSync(marker)) unlinkSync(marker)
}
