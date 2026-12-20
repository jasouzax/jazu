/* Import only exact configured identities or resources explicitly bound to the selected Worker. */
import type { site_config } from "../../../shared/config.ts"
import { cloud_api } from "./api.ts"
import { node_listener_port } from "../../../shared/nodes.ts"
import { access_catalog, parse_access_catalog, type Node_Access } from "../../../shared/node_access.ts"

export type Cloud_Import = { address: string, id: string, state_id?: string }
export type Cloud_Inventory = { imports: Cloud_Import[], variables: Record<string, unknown>, inherited: string[], existing_worker: boolean, deployed_access?:Record<string,Node_Access> }
type Item = { id?: string, uuid?: string, name?: string, title?: string, pattern?: string, script?: string, domain?: string, client_id?: string, config_src?: string, type?: string, hostname?: string, service?: string, content?: string, proxied?: boolean, ttl?: number, policies?: { id: string, precedence?: number }[], meta?: { managed_by_apps?: boolean, managed_by_argo_tunnel?: boolean } }
type Binding = { name: string, type: string, namespace_id?: string, bucket_name?: string, id?: string, text?: string }

export async function discover_cloud(config: site_config, account: string, zone: string, env: NodeJS.ProcessEnv, request: typeof fetch = fetch): Promise<Cloud_Inventory> {
    const api = cloud_api(env.CLOUDFLARE_API_TOKEN!, request), base = `/accounts/${account}`, worker = config.deploy.worker_name, domain = new URL(config.base_url).hostname
    const imports: Cloud_Import[] = [], variables: Record<string, unknown> = { worker_name: worker, pages_project: config.deploy.pages_project, domain, work_owner_email: config.owner.email, node_access: access_catalog(config.servers??[]), nodes: Object.fromEntries((config.servers ?? []).filter(node => node.roles.some(role => ["repo", "api", "pipeline", "editor"].includes(role))).map(node => [node.id, { port: node_listener_port(node) }])) }
    const add = (address: string, id: string, state_id?: string) => {
        if (!id || /[\r\n\0]/.test(id) || imports.some(item => item.address === address)) throw new Error(`Invalid or repeated import for ${address}`)
        imports.push({ address, id, ...(state_id ? { state_id } : {}) })
    }
    const one = (items: Item[], matches: (item: Item) => boolean, label: string) => {
        const selected = items.filter(matches)
        if (selected.length > 1) throw new Error(`Ambiguous ${label}; choose the intended resource in configuration before recovery`)
        return selected[0]
    }
    const settings = await api.optional<{ bindings?: Binding[], migration_tag?: string }>(`${base}/workers/scripts/${worker}/settings`, "Worker settings")
    const bindings = settings?.bindings ?? [], bound = (name: string) => bindings.find(binding => binding.name === name)
    if (settings) {
        add("cloudflare_workers_script.router", `${account}/${worker}`)
        add("cloudflare_workers_script_subdomain.router", `${account}/${worker}`)
        for (const [name, variable] of [["INFRA_REVISION", "infra_revision"], ["PIPELINE_BRANCH", "production_branch"], ["PUBLIC_PROJECTS", "public_projects"], ["PROJECT_CLONE_ORIGINS", "project_clone_origins"], ["PAGES_ORIGIN", "pages_origin"]]) {
            const value = bound(name)?.text
            if (value) variables[variable] = value
        }
    }
    const [pages, buckets, namespaces, databases, dns, routes, domains] = await Promise.all([
        api.list<Item>(`${base}/pages/projects`, "Pages projects"), api.list<Item>(`${base}/r2/buckets`, "R2 buckets", "buckets"),
        api.list<Item>(`${base}/storage/kv/namespaces`, "KV namespaces"), api.list<Item>(`${base}/d1/database`, "D1 databases"),
        api.list<Item>(`/zones/${zone}/dns_records`, "DNS records"), api.list<Item>(`/zones/${zone}/workers/routes`, "Worker routes"),
        api.list<Item>(`${base}/workers/domains`, "Worker Custom Domains"),
    ])
    const project = one(pages, item => item.name === config.deploy.pages_project, "Pages project")
    if (project) {
        add("cloudflare_pages_project.site", `${account}/${config.deploy.pages_project}`)
        const domains = await api.list<Item>(`${base}/pages/projects/${config.deploy.pages_project}/domains`, "Pages domains")
        if (one(domains, item => item.name === domain, "Pages domain")) add("cloudflare_pages_domain.site", `${account}/${config.deploy.pages_project}/${domain}`)
    }
    const bucket_name = bound("ASSETS")?.bucket_name || env.TF_VAR_assets_bucket_name || env.JAZU_ASSETS_BUCKET || "jazu-assets"
    variables.assets_bucket_name = bucket_name
    if (one(buckets, item => item.name === bucket_name, "assets bucket")) add("cloudflare_r2_bucket.assets", `${account}/${bucket_name}/default`, bucket_name)
    for (const [binding, address, fallback] of [["REGISTRY", "registry", env.TF_VAR_kv_namespace_title || "jazu-registry"], ["REPOSITORIES", "repositories", `${worker}-repositories`]]) {
        const id = bound(binding)?.namespace_id
        const selected = one(namespaces, item => id ? item.id === id : item.title === fallback, `${binding} namespace`)
        if (id && !selected) throw new Error(`The Worker's ${binding} namespace is inaccessible; recovery stopped`)
        if (selected) { add(`cloudflare_workers_kv_namespace.${address}`, `${account}/${selected.id}`); if (address === "registry") variables.kv_namespace_title = selected.title }
    }
    const db_id = bound("DB")?.id
    const db = one(databases, item => db_id ? (item.uuid || item.id) === db_id : item.name === (env.TF_VAR_d1_database_name || "jazu"), "D1 database")
    if (db_id && !db) throw new Error("The Worker's D1 database is inaccessible; recovery stopped")
    if (db) { add("cloudflare_d1_database.db", `${account}/${db.uuid || db.id}`); variables.d1_database_name = db.name }
    const add_dns = (name: string, address: string) => {
        const record = one(dns, item => item.name === name && item.type === "CNAME", `DNS CNAME ${name}`)
        if (record) add(address, `${zone}/${record.id}`)
    }
    const add_route = (pattern: string, address: string, script?: string) => {
        const route = one(routes, item => item.pattern === pattern, `route ${pattern}`)
        if (route) {
            if ((route.script || undefined) !== script) throw new Error(`Route ${pattern} belongs to another Worker; recovery stopped`)
            add(address, `${zone}/${route.id}`)
        }
    }
    const site_dns: Record<string, unknown> = {}, custom_domains: Record<string, string> = {}
    for (const name of [domain, `*.${domain}`]) {
        const custom = one(domains, item => item.hostname === name, `Custom Domain ${name}`)
        if (custom) {
            if (custom.service !== worker && !routes.some(route => (route.pattern === `${name}/*` || route.pattern === `*.${domain}/*`) && route.script === worker)) throw new Error(`Custom Domain ${name} belongs to another Worker without a configured front route; enrollment stopped`)
            custom_domains[name] = custom.service!
            add(`cloudflare_workers_custom_domain.site[${JSON.stringify(name)}]`, `${account}/${custom.id}`)
        } else {
            const records = dns.filter(item => item.name === name && ["A", "AAAA", "CNAME"].includes(item.type!))
            if (records.length > 1) throw new Error(`Ambiguous DNS addresses for ${name}; enrollment stopped without changing them`)
            const record = records[0]
            if (record) {
                if (record.meta?.managed_by_apps || record.meta?.managed_by_argo_tunnel) throw new Error(`DNS ${name} is managed by another service; enrollment stopped`)
                add(`cloudflare_dns_record.site[${JSON.stringify(name)}]`, `${zone}/${record.id}`)
                if (record.content) site_dns[name] = { type: record.type, content: record.content, proxied: record.proxied ?? true, ttl: record.ttl ?? 1 }
            }
        }
        add_route(`${name}/*`, `cloudflare_workers_route.router[${JSON.stringify(`${name}/*`)}]`, worker)
    }
    variables.site_dns_records = site_dns
    variables.site_custom_domains = custom_domains
    const node_dns: Record<string, string> = {}, legacy_apps: Record<string, unknown> = {}
    variables.node_legacy_apps = legacy_apps
    variables.node_dns_records = node_dns
    const nodes = Object.keys(variables.nodes as object)
    if (nodes.length) {
        const [tunnels, apps, policies, tokens] = await Promise.all([
            api.list<Item>(`${base}/cfd_tunnel?is_deleted=false`, "Tunnels"), api.list<Item>(`${base}/access/apps`, "Access applications"),
            api.list<Item>(`${base}/access/policies`, "Access policies"), api.list<Item>(`${base}/access/service_tokens`, "Access service tokens"),
        ])
        const service = one(tokens, item => env.ACCESS_CLIENT_ID || env.TF_VAR_access_client_id ? item.client_id === (env.ACCESS_CLIENT_ID || env.TF_VAR_access_client_id) : item.name === `${worker}-nodes`, "node service token")
        if (service) {
            variables.access_service_token_id = service.id
            // Importing a token does not recover its one-time client secret. Reuse its identity in policy.
            variables.manage_access_service_token = false
            if (bound("ACCESS_CLIENT_ID") && bound("ACCESS_CLIENT_SECRET")) variables.inherited_secret_names = ["ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET"]
            else if (!(env.ACCESS_CLIENT_ID || env.TF_VAR_access_client_id) || !(env.ACCESS_CLIENT_SECRET || env.TF_VAR_access_client_secret)) throw new Error("Existing node Access token has no recoverable credentials or Worker bindings; restore its client pair or explicitly replace the service token")
        }
        const policy = one(policies, item => item.name === `${worker}-signed-origin`, "node Access policy")
        if (policy) add("cloudflare_zero_trust_access_policy.node[0]", `${account}/${policy.id}`)
        for (const node of nodes) {
            const index = `[${JSON.stringify(node)}]`, name = `${node}-server.${domain}`
            const tunnel = one(tunnels, item => item.name === `${worker}-${node}`, `${node} tunnel`)
            if (tunnel) {
                if (tunnel.config_src !== "cloudflare") throw new Error(`Tunnel ${node} is locally managed; human migration is required`)
                add(`cloudflare_zero_trust_tunnel_cloudflared.node${index}`, `${account}/${tunnel.id}`)
                add(`cloudflare_zero_trust_tunnel_cloudflared_config.node${index}`, `${account}/${tunnel.id}`)
            }
            const application = one(apps, item => item.domain === name && (!item.type || item.type === "self_hosted"), `${node} Access application`)
            if (application) add(`cloudflare_zero_trust_access_application.node${index}`, `accounts/${account}/${application.id}`)
            const descriptor = config.servers.find(item => item.id === node)!, d = descriptor.deployment
            const managed = d?.platform === "win32" || d?.directory === `/opt/jazu/nodes/${node}/code` && d.site_directory === `/opt/jazu/nodes/${node}/site`
            const record = one(dns, item => item.name === name && item.type === "CNAME", `${node} origin DNS`)
            if (!managed && record?.content) node_dns[node] = record.content
            if (!managed && application?.policies) legacy_apps[node] = {name: application.name, policies: application.policies.map((policy, index) => ({id: policy.id, precedence: policy.precedence ?? index + 1}))}
            add_dns(name, `cloudflare_dns_record.node${index}`)
            add_route(`${name}/*`, `cloudflare_workers_route.node${index}`)
        }
    }
    return { imports, variables, inherited: bindings.filter(item => item.type === "secret_text").map(item => item.name), existing_worker: Boolean(settings),deployed_access:parse_access_catalog(bound("NODE_ACCESS")?.text??"{}") }
}
