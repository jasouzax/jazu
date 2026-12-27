import { existsSync, mkdirSync, writeFileSync, copyFileSync, readdirSync, readFileSync, unlinkSync, rmSync, realpathSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { inside } from "../../../shared/paths.ts"
import { spawnSync } from "node:child_process"
import { build as esbuild_build } from "esbuild"
import type { site_config } from "../../../shared/config.ts"
import type { build_result } from "../../../engine/build/build.ts"
import { stage_pages, wrangler_pages_deploy } from "./publish.ts"
import type { Asset_Upload } from "./publish.ts"
import { clone_origins, project_declarations } from "../../../shared/content/pipeline.ts"
import { role_origin,node_listener_port } from "../../../shared/nodes.ts"
import { fileURLToPath } from "node:url"
import type { Deployment_Decision } from "./revision.ts"
import { persist_cloud_outputs } from "./outputs.ts"
import { roles } from "../../server/role.ts"
import { access_catalog, node_access } from "../../../shared/node_access.ts"
import type { Cloud_Inventory } from "./discover.ts"
import { reconciliation_imports, assert_safe_enrollment } from "./reconcile.ts"
import { connect_state, type Remote_State } from "./state.ts"
import { publish_repository_sources } from "./repositories.ts"

export type asset_upload = Asset_Upload

// Staging (including the optional overlay such as the static git mirror) lives in publish.ts and is shared with CD.
export async function prepare_deploy(root: string, out: string, result: build_result, limit = 25 * 1024 * 1024, overlay_dir?: string, revision?: number): Promise<{ pages_dir: string, worker_bundle: string, var_file: string, uploads: asset_upload[] }> {
    const latest = join(root, ".cache/deploy/latest.json")
    const previous = existsSync(latest) ? JSON.parse(readFileSync(latest, "utf8")) as { pages_dir?: unknown } : undefined
    const { stage, pages, uploads } = stage_pages(root, out, limit, overlay_dir)
    let completed = false
    try {
        // Terraform uploads a single ES module, so bundle the Worker (and its local imports) here.
        const worker_bundle = join(stage, "worker.js")
        const worker_entry = fileURLToPath(new URL("../../../cloud/router/index.ts", import.meta.url))
        await esbuild_build({ entryPoints: [worker_entry], outfile: worker_bundle, bundle: true, format: "esm", platform: "browser", external: ["node:crypto"], target: "es2022", minify: false, logLevel: "silent" })
        const projects = [...new Set(result.model.objects.filter(node => node.tag === "project").map(node => node.attrs.id))]
        const var_file = join(stage, "deploy.auto.tfvars.json")
        writeFileSync(var_file, JSON.stringify({
            worker_name: result.model.config.deploy.worker_name,
            pages_project: result.model.config.deploy.pages_project,
            domain: new URL(result.model.config.base_url).hostname,
            public_projects: JSON.stringify(projects),
            project_clone_origins: JSON.stringify(clone_origins(project_declarations(result.model.objects))),
            personal_origin: role_origin(result.model.config, "repo") ?? null,
            ...(revision !== undefined ? { infra_revision: String(revision) } : {}),
            worker_bundle,
            migration_runner: [process.execPath],
            work_owner_email: result.model.config.owner.email,
            node_access: access_catalog(result.model.config.servers),
            nodes: Object.fromEntries(result.model.config.servers.filter(node => node.roles.some(role => ["repo", "api", "pipeline", "editor"].includes(role))).map(node => [node.id, { port:node_listener_port(node) }])),
            manage_access_service_token: process.env.TF_VAR_manage_access_service_token !== undefined ? process.env.TF_VAR_manage_access_service_token === "true" : process.env.ACCESS_TOKEN_MANAGED === "true" || !(process.env.ACCESS_CLIENT_ID || process.env.TF_VAR_access_client_id),
            large_assets: uploads.map(upload => ({ key: upload.key, file: upload.file, content_type: upload.content_type })),
        }, null, 2))
        writeFileSync(join(stage, "uploads.json"), JSON.stringify(uploads, null, 2))
        mkdirSync(join(root, ".cache/deploy"), { recursive: true })
        writeFileSync(latest, JSON.stringify({ pages_dir: pages, worker_bundle, var_file, uploads }, null, 2))
        completed = true
        // Cloud operations are serialized by with_cloud_lock. Retain one reviewable preview, not every prior site copy.
        if (typeof previous?.pages_dir === "string") {
            const retired = dirname(resolve(previous.pages_dir)), parent = resolve(root, ".cache/deploy")
            if (dirname(retired) === parent && /^\d+_[a-f\d]{8}$/.test(basename(retired)) && resolve(previous.pages_dir) === join(retired, "pages") && retired !== resolve(stage) && existsSync(retired)) {
                if (!inside(realpathSync(parent), realpathSync(retired))) throw new Error("Retired deployment junction escapes cache")
                rmSync(retired, { recursive: true, force: true, maxRetries: 3 })
            }
        }
        return { pages_dir: pages, worker_bundle, var_file, uploads }
    } finally {
        if (!completed) rmSync(stage, { recursive: true, force: true, maxRetries: 3 })
    }
}

// Loads <root>/.env (variables already set in the shell win) and maps the personal-node secrets to Terraform
// variables, so each value is written once. Anything else prefixed TF_VAR_ is read by Terraform directly.
export function load_env(root: string): void {
    const file = join(root, ".env")
    if (process.env.JAZU_ENV_SCOPED !== "1" && existsSync(file)) process.loadEnvFile(file)
    if (process.env.AUTH_JWT_SECRET && !process.env.TF_VAR_auth_jwt_secret) process.env.TF_VAR_auth_jwt_secret = process.env.AUTH_JWT_SECRET
    if (process.env.PIPELINE_SECRET && !process.env.TF_VAR_pipeline_secret) process.env.TF_VAR_pipeline_secret = process.env.PIPELINE_SECRET
    for (const [name, variable] of [["GOOGLE_CLIENT_ID", "TF_VAR_google_client_id"], ["GOOGLE_CLIENT_SECRET", "TF_VAR_google_client_secret"], ["GOOGLE_ADMIN_SUB", "TF_VAR_google_admin_sub"], ["OWNER_CLAIM_HASH", "TF_VAR_owner_claim_hash"], ["ORIGIN_HMAC_SECRET", "TF_VAR_origin_hmac_secret"], ["ACCESS_CLIENT_ID", "TF_VAR_access_client_id"], ["ACCESS_CLIENT_SECRET", "TF_VAR_access_client_secret"], ["SERVER_AGENT_SECRET", "TF_VAR_server_agent_secret"]]) {
        if (process.env[name] && !process.env[variable]) process.env[variable] = process.env[name]
    }
    for (const name of ["ACCESS_SERVICE_TOKEN_ID", "WORK_FALLBACK_KEY", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]) if (process.env[name] && !process.env[`TF_VAR_${name.toLowerCase()}`]) process.env[`TF_VAR_${name.toLowerCase()}`] = process.env[name]
}

function run(root: string, command: string, args: string[], env: NodeJS.ProcessEnv = {}, capture = false): string | void {
    const environment = { ...process.env, ...env }
    if (environment.JAZU_DEPLOY_API_TOKEN) environment.CLOUDFLARE_API_TOKEN = environment.JAZU_DEPLOY_API_TOKEN
    const result = spawnSync(command, args, { cwd: root, stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit", encoding: "utf8", env: environment, windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
    if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("Terraform is required for cloud setup/recovery/deployment; install Terraform >=1.10 or set TERRAFORM_BIN to its executable")
    if (result.status !== 0) throw new Error(`${command} ${args[0] ?? ""} failed (${result.status ?? result.error?.message})`)
    if (capture) return result.stdout
}

export function terraform(root: string, args: string[], execute = run, capture = false, env: NodeJS.ProcessEnv = {}, directory?: string): string | void {
    const source = fileURLToPath(new URL("../../../cloud/", import.meta.url)), workspace = join(root, ".cache/cloud/source"), copied: string[] = []
    const copy = (relative: string): void => {
        const directory = join(source, relative)
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            if (entry.isDirectory()) { if (!entry.name.startsWith(".")) copy(join(relative, entry.name)); continue }
            if (!entry.isFile() || !/\.(tf|sql|ts)$|\.lock\.hcl$/.test(entry.name)) continue
            const destination = join(workspace, "cloud", relative, entry.name)
            mkdirSync(join(destination, ".."), { recursive: true }); copyFileSync(join(directory, entry.name), destination)
            copied.push(join("cloud", relative, entry.name))
        }
    }
    copy("infra"); copy("db")
    const manifest = join(workspace, "CODE.json"), previous: unknown = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) : []
    if (Array.isArray(previous)) for (const file of previous) {
        if (typeof file !== "string" || copied.includes(file) || !/\.(tf|sql|ts)$|\.lock\.hcl$/.test(file)) continue
        const target = resolve(workspace, file), base = resolve(workspace)
        if (!target.startsWith(base + (process.platform === "win32" ? "\\" : "/"))) throw new Error("Terraform source manifest escapes its workspace")
        if (existsSync(target)) unlinkSync(target)
    }
    writeFileSync(manifest, JSON.stringify(copied))
    const local_terraform = join(root, ".cache/tools/terraform", process.platform === "win32" ? "terraform.exe" : "terraform")
    const executable = process.env.TERRAFORM_BIN || env.TERRAFORM_BIN || (existsSync(local_terraform) ? local_terraform : "terraform")
    return execute(root, executable, [`-chdir=${directory ?? join(workspace, "cloud/infra")}`, ...args], env, capture)
}

// Terraform resources each target covers (dependencies such as the R2 bucket come along automatically).
const targets: Record<string, string[]> = {
    pages: ["cloudflare_pages_project.site", "aws_s3_object.large_assets"],
    worker: ["cloudflare_workers_script.router", "cloudflare_workers_script_subdomain.router", "cloudflare_workers_route.router", "terraform_data.d1_migrations"],
}

export async function deploy(root: string, out: string, result: build_result, target: string, dry_run: boolean, options: { plan?: boolean, decision?: Deployment_Decision, execute?: typeof run, publish?: typeof wrangler_pages_deploy, repositories?: typeof publish_repository_sources, state?: Remote_State, inventory?: Cloud_Inventory } = {}): Promise<void> {
    if (!["pages", "worker", "all"].includes(target)) throw new Error("target must be pages, worker or all")
    load_env(root)
    if (!options.plan && options.decision && !options.decision.apply && (!options.decision.publish || target === "worker")) {
        if (!dry_run) await (options.repositories ?? publish_repository_sources)(root, result.model.config.deploy.worker_name, { domain: new URL(result.model.config.base_url).hostname })
        console.log("Infrastructure and Pages are already current; repository metadata was checked")
        return
    }
    const stage = await prepare_deploy(root, out, result, undefined, undefined, options.decision?.revision)
    if (options.inventory) {
        const variables = JSON.parse(readFileSync(stage.var_file, "utf8"))
        for (const name of ["site_dns_records", "site_custom_domains", "node_dns_records", "node_legacy_apps"]) variables[name] = options.inventory.variables[name] ?? {}
        writeFileSync(stage.var_file, JSON.stringify(variables, null, 2))
    }
    console.log(`Prepared Pages files, Worker bundle and Terraform variables; ${stage.uploads.length} large assets go to R2. See .cache/deploy/latest.json`)
    if (dry_run) {
        console.log(`Dry run: nothing applied. To preview the infrastructure changes run:\n  terraform -chdir=cloud/infra plan -var-file=${stage.var_file}`)
        return
    }
    if (!process.env.CLOUDFLARE_API_TOKEN) throw new Error("CLOUDFLARE_API_TOKEN is not set (shell or .env)")
    const flags = target === "all" ? [] : targets[target].map(item => `-target=${item}`)
    if (options.plan || options.decision?.apply !== false) {
        const backend_env = options.state ? await connect_state(options.state, (args, env, capture, directory) => terraform(root, args, options.execute, capture, env, directory)) : undefined
        if (!options.state) terraform(root, ["init", "-input=false"], options.execute)
        if (options.inventory) {
            const state = options.state?.mode === "new" ? {} : JSON.parse(String(terraform(root, ["state", "pull"], options.execute, true, backend_env)))
            const document = reconciliation_imports(options.inventory, state)
            writeFileSync(join(root, ".cache/cloud/source/cloud/infra/jazu_reconcile.tf"), document)
        }
        terraform(root, ["plan", "-input=false", `-var-file=${stage.var_file}`, ...flags], options.execute, false, backend_env)
        if (options.plan) return
        terraform(root, ["apply", "-auto-approve", "-input=false", `-var-file=${stage.var_file}`, ...flags], options.execute, false, backend_env)
        const outputs = terraform(root, ["output", "-json"], options.execute, true, backend_env)
        if (typeof outputs !== "string") throw new Error("Terraform outputs could not be read; no generated credentials were written")
        persist_cloud_outputs(root, JSON.parse(outputs))
    } else console.log("Skipped infrastructure: deployed revision is equal or newer (use cloud force to override)")
    await (options.repositories ?? publish_repository_sources)(root, result.model.config.deploy.worker_name, { domain: new URL(result.model.config.base_url).hostname })
    if (target !== "worker" && options.decision?.publish !== false) {
        // Terraform has no resource for Pages direct-upload deployments, so this is the one remaining wrangler call.
        ;(options.publish ?? wrangler_pages_deploy)(root, stage.pages_dir, result.model.config.deploy.pages_project, ["--branch", "master"])
    }
}

/* Enrolling a node updates origins and the Worker without compiling or publishing the authored website. */
export async function deploy_node_enrollment(root: string, config: site_config, inventory: Cloud_Inventory, state: Remote_State, revision: number, plan_only = false): Promise<void> {
    load_env(root)
    const stage = join(root, ".cache/cloud/enrollment"); mkdirSync(stage, { recursive: true })
    const worker_bundle = join(stage, "worker.js"), var_file = join(stage, "enrollment.tfvars.json"), plan = join(stage, "enrollment.tfplan")
    await esbuild_build({ entryPoints: [fileURLToPath(new URL("../../../cloud/router/index.ts", import.meta.url))], outfile: worker_bundle, bundle: true, format: "esm", platform: "browser", external: ["node:crypto"], target: "es2022", logLevel: "silent" })
    writeFileSync(var_file, JSON.stringify({ ...inventory.variables, node_access:enrollment_access(config,inventory,process.env.JAZU_NODE_ENROLL_ID), worker_bundle, infra_revision: String(revision), personal_origin: role_origin(config, "repo") ?? null, inherited_secret_names: JSON.parse(process.env.TF_VAR_inherited_secret_names ?? "[]"), object_migrations: JSON.parse(process.env.TF_VAR_object_migrations ?? "null"), manage_access_service_token: process.env.ACCESS_TOKEN_MANAGED === "true" || !(process.env.ACCESS_CLIENT_ID || process.env.TF_VAR_access_client_id), migration_runner: [process.execPath] }, null, 2))
    const env = await connect_state(state, (args, extra, capture, directory) => terraform(root, args, undefined, capture, extra, directory))
    const existing = state.mode === "new" ? {} : JSON.parse(String(terraform(root, ["state", "pull"], undefined, true, env)))
    writeFileSync(join(root, ".cache/cloud/source/cloud/infra/jazu_reconcile.tf"), reconciliation_imports(inventory, existing))
    terraform(root, ["plan", "-input=false", `-var-file=${var_file}`, ...enrollment_targets(config, process.env.JAZU_NODE_ENROLL_ID).map(item => `-target=${item}`), `-out=${plan}`], undefined, true, env)
    const planned = JSON.parse(String(terraform(root, ["show", "-json", plan], undefined, true, env))) as { resource_changes?: { address: string, change: { actions: string[] } }[] }
    assert_safe_enrollment(planned, process.env.JAZU_NODE_ENROLL_ID)
    for (const item of planned.resource_changes ?? []) if (!item.change.actions.every(action => action === "no-op" || action === "read")) console.log(`Node enrollment: ${item.change.actions.join("/")} ${item.address}`)
    if (plan_only) return
    terraform(root, ["apply", "-input=false", plan], undefined, false, env)
    persist_cloud_outputs(root, JSON.parse(String(terraform(root, ["output", "-json"], undefined, true, env))))
}

export function enrollment_targets(config: Pick<site_config, "servers">, id?: string): string[] {
    const selected = id ? config.servers.filter(node => node.id === id) : config.servers
    if (id && !selected.length) throw Error("The enrollment node is not in the public catalog")
    const shared = ["cloudflare_workers_script.router", "cloudflare_zero_trust_access_policy.node", "cloudflare_zero_trust_access_service_token.node"]
    const resources = ["cloudflare_zero_trust_tunnel_cloudflared.node", "cloudflare_zero_trust_tunnel_cloudflared_config.node", "cloudflare_zero_trust_access_application.node", "cloudflare_workers_route.node", "cloudflare_dns_record.node", "data.cloudflare_zero_trust_tunnel_cloudflared_token.node"]
    return [...shared, ...selected.filter(node => node.roles.some(role => ["repo", "api", "pipeline", "editor"].includes(role))).flatMap(node => resources.map(resource => resource + "[" + JSON.stringify(node.id) + "]"))]
}
export function enrollment_access(config:Pick<site_config,"servers">,inventory:Cloud_Inventory,id?:string){
    if(!id)return access_catalog(config.servers)
    const node=config.servers.find(node=>node.id===id)
    if(!node)throw Error("The enrollment node is not in the public catalog")
    return {...inventory.deployed_access,[id]:node_access(node.access)}
}
