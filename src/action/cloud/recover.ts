/* Recovery uses Terraform's importer, never fabricates provider state or applies a deployment. */
import { build } from "esbuild"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { site_config } from "../../../shared/config.ts"
import { discover_cloud, type Cloud_Inventory } from "./discover.ts"
import { inspect_state, activate_state, connect_state } from "./state.ts"
import { terraform } from "./deploy.ts"
import { persist_generated } from "./preflight.ts"

type Execute = Parameters<typeof terraform>[2]
function imported(root: string, contents?: string): Map<string, string> {
    const file = join(root, ".cache/cloud/source/cloud/infra/terraform.tfstate"), values = new Map<string, string>()
    if (contents === undefined && !existsSync(file)) return values
    const state = JSON.parse(contents ?? readFileSync(file, "utf8"))
    if (state.version !== 4 || !Array.isArray(state.resources)) throw new Error("Invalid recovery state; original preserved")
    for (const resource of state.resources) if (resource.mode === "managed") for (const instance of resource.instances ?? []) {
        const index = instance.index_key === undefined ? "" : `[${JSON.stringify(instance.index_key)}]`
        values.set(`${resource.module ? `${resource.module}.` : ""}${resource.type}.${resource.name}${index}`, String(instance.attributes?.id ?? ""))
    }
    return values
}
export async function recover_cloud(root: string, config: site_config, env: NodeJS.ProcessEnv, options: { dry_run?: boolean, inventory?: Cloud_Inventory, execute?: Execute } = {}, request: typeof fetch = fetch): Promise<Cloud_Inventory> {
    const account = env.CLOUDFLARE_ACCOUNT_ID || env.TF_VAR_account_id!, zone = env.CLOUDFLARE_ZONE_ID || env.TF_VAR_zone_id!
    const inventory = options.inventory ?? await discover_cloud(config, account, zone, env, request)
    const directory = join(root, ".cache/cloud/source/cloud/infra"), report = join(root, ".cache/cloud/recovery.json")
    const info = await inspect_state(root, config, env, { plan: true, deployed: inventory.imports.length > 0, recover: true }, request)
    mkdirSync(join(root, ".cache/cloud"), { recursive: true })
    writeFileSync(report, JSON.stringify({ domain: new URL(config.base_url).hostname, imports: inventory.imports, variables: inventory.variables, inherited_bindings: inventory.inherited, remote_state: info.mode === "remote", state_bucket: info.bucket, state_key: info.key, note: "Recovery imports metadata only; it does not apply infrastructure, upload assets, rotate deployed secrets or run database migrations." }, null, 2))
    console.log(`Cloud recovery: ${inventory.imports.length} existing resources discovered; report: ${report}`)
    if (options.dry_run) { console.log("Dry run: no credentials, Terraform state or provider resources changed."); return inventory }
    const preserved = env.TF_VAR_inherited_secret_names ? JSON.parse(env.TF_VAR_inherited_secret_names) as string[] : []
    const variables: Record<string, unknown> = { ...inventory.variables, object_migrations: null, migrations_enabled: false, inherited_secret_names: [...new Set([...preserved, ...inventory.inherited.filter(name => ["AUTH_JWT_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ADMIN_SUB", "OWNER_CLAIM_HASH", "ORIGIN_HMAC_SECRET", "SERVER_AGENT_SECRET", "WORK_FALLBACK_KEY", "VAPID_PRIVATE_KEY", "PIPELINE_SECRET", "ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET"].includes(name))])] }
    for (const alias of ["assets_bucket_name", "kv_namespace_title", "d1_database_name"]) {
        const configured = env[`TF_VAR_${alias}`]
        if (configured && configured !== variables[alias as keyof typeof variables]) throw new Error(`Configured TF_VAR_${alias} conflicts with the deployed Worker; resolve the selection before recovery`)
    }
    const saved: Record<string, string> = {}
    for (const name of ["assets_bucket_name", "kv_namespace_title", "d1_database_name", "access_service_token_id", "manage_access_service_token"]) {
        const value = inventory.variables[name]
        if (value !== undefined) saved[`TF_VAR_${name}`] = String(value)
    }
    mkdirSync(directory, { recursive: true })
    const local = join(directory, "terraform.tfstate")
    if (existsSync(local)) writeFileSync(join(directory, `terraform.tfstate.before-recovery-${Date.now()}`), readFileSync(local), { mode: 0o600, flag: "wx" })
    const bundle = join(root, ".cache/cloud/recovery-worker.js")
    await build({ entryPoints: [fileURLToPath(new URL("../../../cloud/router/index.ts", import.meta.url))], outfile: bundle, bundle: true, format: "esm", platform: "browser", external: ["node:crypto"], target: "es2022", logLevel: "error" })
    const var_file = join(directory, "recovery.tfvars.json")
    writeFileSync(var_file, JSON.stringify({ ...variables, worker_bundle: bundle }, null, 2))
    const run = (args: string[], capture = false, extra: NodeJS.ProcessEnv = {}, directory?: string) => terraform(root, args, options.execute, capture, { ...env, ...extra }, directory)
    if (info.mode === "remote") {
        const backend = await connect_state({ ...info, plan: false }, (args, extra, capture, directory) => run(args, capture, extra, directory), request)
        const current = imported(root, String(run(["state", "pull"], true, backend)))
        for (const item of inventory.imports) {
            const id = current.get(item.address)
            if (id !== undefined) {
                if (![item.id, item.state_id, item.id.split("/").at(-1)].includes(id)) throw Error(`Existing state maps ${item.address} to another resource; recovery stopped`)
                continue
            }
            run(["import", "-input=false", `-var-file=${var_file}`, item.address, item.id], true, backend)
            console.log(`Recovered ${item.address}`)
        }
        if (Object.keys(saved).length) persist_generated(root, { ...saved, JAZU_TF_STATE_BUCKET: info.bucket }, env)
        console.log("Cloud recovery reconciled the existing remote state. Run cloud plan to review deployment changes.")
        return inventory
    }
    if (inventory.imports.some(item => !imported(root).has(item.address))) {
        // Repair generated backend/import configuration from an interrupted handoff before parsing it.
        const local_backend = await activate_state({ ...info, plan: true }, request)
        run(["init", "-backend=false", "-input=false"], false, local_backend.env)
    }
    for (const item of inventory.imports) {
        const current = imported(root).get(item.address)
        if (current !== undefined) {
            if (current !== item.id && current !== (item.state_id ?? item.id.split("/").at(-1))) throw new Error(`Existing state maps ${item.address} to another resource; recovery stopped without overwriting it`)
            continue
        }
        // Capture provider diagnostics: Terraform can include imported secret state in its output.
        run(["import", "-input=false", `-var-file=${var_file}`, item.address, item.id], true)
        console.log(`Recovered ${item.address}`)
    }
    if (Object.keys(saved).length) persist_generated(root, saved, env)
    const recovered = await inspect_state(root, config, env, { plan: false, deployed: inventory.imports.length > 0 }, request)
    await connect_state(recovered, (args, extra, capture, directory) => run(args, capture, extra, directory), request)
    persist_generated(root, { JAZU_TF_STATE_BUCKET: recovered.bucket }, env)
    console.log("Cloud recovery complete. State is backed up in private R2 storage. Run cloud plan to review deployment changes.")
    return inventory
}
