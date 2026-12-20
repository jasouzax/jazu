/* Recovery rehearsals use real local Terraform-shaped state and a synthetic Cloudflare boundary. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolve_config } from "../../../../shared/config.ts"
import { cloud_api } from "../../../../src/action/cloud/api.ts"
import { discover_cloud } from "../../../../src/action/cloud/discover.ts"
import { recover_cloud } from "../../../../src/action/cloud/recover.ts"
import { provision_cloud_tokens } from "../../../../src/action/cloud/tokens.ts"
import { cloud_preflight } from "../../../../src/action/cloud/preflight.ts"
import { write_permissions } from "../../../../src/action/cloud/permissions.ts"

const account = "a".repeat(32), zone = "b".repeat(32), token_id = "c".repeat(32)
const config = resolve_config({ base_url: "https://example.com", owner: { email: "owner@example.com" }, deploy: { worker_name: "site_router", pages_project: "site" }, servers: [] })
function fixture(t: { after(fn: () => void): void }) {
    const root = mkdtempSync(join(tmpdir(), "jazu-recover-")), env: NodeJS.ProcessEnv = { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_ZONE_ID: zone, CLOUDFLARE_API_TOKEN: "synthetic-bootstrap", R2_ACCESS_KEY_ID: "synthetic-r2-id", R2_SECRET_ACCESS_KEY: "synthetic-r2-secret", GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "private-google" }
    t.after(() => rmSync(root, { force: true, recursive: true }))
    const bindings = [
        { name: "ASSETS", type: "r2_bucket", bucket_name: "production-assets" },
        { name: "REGISTRY", type: "kv_namespace", namespace_id: "registry-id" },
        { name: "REPOSITORIES", type: "kv_namespace", namespace_id: "repositories-id" },
        { name: "DB", type: "d1", id: "database-id" },
        { name: "AUTH_JWT_SECRET", type: "secret_text" },
        { name: "GOOGLE_CLIENT_SECRET", type: "secret_text" },
    ]
    const calls: { path: string, method: string }[] = []
    const data: Record<string, unknown> = {
        [`/accounts/${account}/workers/scripts/site_router/settings`]: { bindings },
        [`/accounts/${account}/workers/domains`]: [],
        [`/accounts/${account}/pages/projects`]: [{ name: "site" }, { name: "staging" }],
        [`/accounts/${account}/pages/projects/site/domains`]: [{ name: "example.com" }],
        [`/accounts/${account}/r2/buckets`]: { buckets: [{ name: "production-assets" }, { name: "staging-assets" }] },
        [`/accounts/${account}/storage/kv/namespaces`]: [{ id: "registry-id", title: "production-registry" }, { id: "repositories-id", title: "site_router-repositories" }],
        [`/accounts/${account}/d1/database`]: [{ uuid: "database-id", name: "production-db" }],
        [`/zones/${zone}/dns_records`]: [{ id: "dns-id", name: "example.com", type: "CNAME" }, { id: "txt-id", name: "example.com", type: "TXT" }],
        [`/zones/${zone}/workers/routes`]: [{ id: "route-id", pattern: "example.com/*", script: "site_router" }],
    }
    const request = (async (input: string | URL, init: RequestInit = {}) => {
        const path = new URL(String(input)).pathname.replace("/client/v4", "")
        calls.push({ path, method: init.method || "GET" })
        if (path.includes("/r2/buckets/jazu-state-")) return new Response(null, { status: 404 })
        if (init.method === "POST" && path.endsWith("/r2/buckets")) return Response.json({ success: true, result: {} })
        if (!(path in data)) throw new Error(`Unexpected synthetic provider request: ${path}`)
        return Response.json({ success: true, result: data[path] })
    }) as typeof fetch
    return { root, env, bindings, calls, data, request }
}

test("discovery follows production bindings, excludes staging and distinguishes CNAME from TXT", async t => {
    const f = fixture(t), inventory = await discover_cloud(config, account, zone, f.env, f.request)
    assert.equal(inventory.variables.assets_bucket_name, "production-assets")
    assert.equal(inventory.variables.kv_namespace_title, "production-registry")
    assert.equal(inventory.variables.d1_database_name, "production-db")
    assert(inventory.imports.some(item => item.address === "cloudflare_d1_database.db" && item.id.endsWith("/database-id")))
    assert(inventory.imports.some(item => item.address === 'cloudflare_dns_record.site["example.com"]' && item.id.endsWith("/dns-id")))
    assert(!JSON.stringify(inventory.imports).includes("staging"))
    assert(f.calls.every(call => call.method === "GET"))
})

test("ambiguous resources and foreign Worker routes stop recovery", async t => {
    const f = fixture(t)
    f.data[`/zones/${zone}/workers/routes`] = [{ id: "route-id", pattern: "example.com/*", script: "someone_else" }]
    await assert.rejects(discover_cloud(config, account, zone, f.env, f.request), /another Worker/)
    f.data[`/zones/${zone}/workers/routes`] = []
    f.data[`/accounts/${account}/pages/projects`] = [{ name: "site" }, { name: "site" }]
    await assert.rejects(discover_cloud(config, account, zone, f.env, f.request), /Ambiguous/)
})

test("dry-run recovery writes a credential-free manifest but no state or private configuration", async t => {
    const f = fixture(t)
    let executed = false
    await recover_cloud(f.root, config, f.env, { dry_run: true, execute: () => { executed = true } }, f.request)
    const report = readFileSync(join(f.root, ".cache/cloud/recovery.json"), "utf8")
    for (const secret of ["synthetic-bootstrap", "synthetic-r2-secret", "private-google"]) assert(!report.includes(secret))
    assert(!existsSync(join(f.root, ".env")))
    assert(!existsSync(join(f.root, ".cache/cloud/source/cloud/infra/terraform.tfstate")))
    assert.equal(executed, false)
    assert(f.calls.every(call => call.method === "GET"))
})

test("recovery resumes imports after interruption and backs up state without apply or migrations", async t => {
    const f = fixture(t), inventory = await discover_cloud(config, account, zone, f.env, f.request)
    const dir = join(f.root, ".cache/cloud/source/cloud/infra"), file = join(dir, "terraform.tfstate")
    const actions: string[] = [], counts = new Map<string, number>()
    let uploaded: unknown
    const request = (async (input: string | URL, init?: RequestInit) => String(input).includes(".r2.cloudflarestorage.com") ? uploaded ? Response.json(uploaded) : new Response(null, { status: 404 }) : f.request(input, init)) as typeof fetch
    let interrupted = false
    const execute = (_root: string, _command: string, args: string[]) => {
        const action = args[1]; actions.push(action)
        if (action === "state") { uploaded = JSON.parse(readFileSync(args.at(-1)!, "utf8")); return "" }
        if (action !== "import") return ""
        const address = args.at(-2)!, id = args.at(-1)!
        if (!interrupted && counts.size === 1) { interrupted = true; throw new Error("synthetic interrupted importer") }
        const match = /^(\w+)\.(\w+)(?:\[(.*)\])?$/.exec(address)!
        const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { version: 4, serial: 0, lineage: "recovery-test", resources: [] }
        state.resources.push({ mode: "managed", type: match[1], name: match[2], instances: [{ ...(match[3] ? { index_key: JSON.parse(match[3]) } : {}), attributes: { id: inventory.imports.find(item => item.address === address)?.state_id ?? id.split("/").at(-1) } }] })
        state.serial++; mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify(state))
        counts.set(address, (counts.get(address) ?? 0) + 1)
        return "provider diagnostic containing synthetic-private-data"
    }
    await assert.rejects(recover_cloud(f.root, config, f.env, { inventory, execute }, request), /synthetic interrupted/)
    await recover_cloud(f.root, config, f.env, { inventory, execute }, request)
    assert.equal(counts.size, inventory.imports.length)
    assert([...counts.values()].every(count => count === 1))
    assert(actions.includes("state"))
    assert(!actions.includes("apply") && !actions.includes("plan"))
    assert.equal(JSON.parse(readFileSync(join(dir, "recovery.tfvars.json"), "utf8")).migrations_enabled, false)
    assert(!readFileSync(join(f.root, ".cache/cloud/recovery.json"), "utf8").includes("synthetic-private-data"))
})

test("Pages pagination respects its smaller page size and R2 cursor pages are exhausted", async () => {
    const calls: URL[] = []
    const request = (async (input: string) => {
        const url = new URL(input); calls.push(url)
        if (url.pathname.includes("/pages/")) {
            assert.equal(url.searchParams.get("per_page"), "10")
            return Response.json({ success: true, result: [url.searchParams.get("page")], result_info: { total_pages: 2 } })
        }
        return Response.json({ success: true, result: url.searchParams.has("cursor") ? { buckets: ["second"], truncated: false } : { buckets: ["first"], truncated: true, cursor: "next" } })
    }) as typeof fetch
    const api = cloud_api("synthetic", request)
    assert.deepEqual(await api.list("/accounts/example/pages/projects", "Pages"), ["1", "2"])
    assert.deepEqual(await api.list("/accounts/example/r2/buckets", "R2", "buckets"), ["first", "second"])
    assert.equal(calls.length, 4)
})

test("an explicit recovery reconnects intact remote state and clears a completed migration record", async t => {
    const f = fixture(t), inventory = await discover_cloud(config, account, zone, f.env, f.request)
    const directory = join(f.root, ".cache/cloud/source/cloud/infra")
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, "jazu_state_migration.json"), JSON.stringify({ migration: { fingerprint: "completed" } }))
    const request = (async (input: string | URL, init?: RequestInit) => {
        if (String(input).includes(".r2.cloudflarestorage.com")) return Response.json({ version: 4, lineage: "remote", serial: 1, resources: [{ type: "example", name: "one" }], outputs: {} })
        if (String(input).includes("/r2/buckets/jazu-state-")) return Response.json({ success: true, result: {} })
        return f.request(input, init)
    }) as typeof fetch
    const actions: string[] = []
    await recover_cloud(f.root, config, f.env, { inventory, execute: (_root, _binary, args) => { actions.push(args[1]); return args[1] === "state" ? JSON.stringify({version:4, resources:[]}) : "" } }, request)
    assert.equal(actions[0], "init"); assert.equal(actions[1], "state"); assert.equal(actions.filter(action => action === "import").length, inventory.imports.length)
    assert(!existsSync(join(directory, "jazu_state_migration.json")))
})

test("only 404 is treated as missing; denied resource metadata cannot become a fresh installation", async () => {
    const api = cloud_api("synthetic", (async () => Response.json({ success: false, errors: [{ message: "private-provider-detail" }] }, { status: 403 })) as typeof fetch)
    await assert.rejects(api.optional("/anything", "settings"), error => /403/.test(String(error)) && !String(error).includes("private-provider-detail"))
})

function token_provider(write = true) {
    const calls: RequestInit[] = [], source = "user-id", read_group = { id: "user-read", name: "API Tokens Read", scopes: ["com.cloudflare.api.user"] }, write_group = { id: "user-write", name: "API Tokens Write", scopes: ["com.cloudflare.api.user"] }
    const request = (async (input: string, init: RequestInit = {}) => {
        const path = new URL(input).pathname
        calls.push(init)
        if (path.includes("/accounts/") && path.endsWith("/verify")) return Response.json({ success: false }, { status: 401 })
        if (path.endsWith("/verify")) return Response.json({ success: true, result: { id: source, status: "active" } })
        if (path.endsWith("/permission_groups")) return Response.json({ success: true, result: [read_group, write_group, { id: "d1-read", name: "D1 Read", scopes: ["com.cloudflare.api.account"] }, { id: "kv-read", name: "Workers KV Storage Read", scopes: ["com.cloudflare.api.account"] }] })
        if (path.endsWith(`/${source}`)) return Response.json({ success: true, result: { policies: [{ effect: "allow", resources: { "com.cloudflare.api.user.user-id": "*" }, permission_groups: write ? [read_group, write_group] : [read_group] }] } })
        if (init.method === "POST") return Response.json({ success: true, result: { id: `created-${calls.length}`, value: `synthetic-created-${calls.length}` } })
        throw new Error("Unexpected token provider call")
    }) as typeof fetch
    return { calls, request }
}

test("child token creation requires write permission and dry runs never issue tokens", async t => {
    const f = fixture(t), denied = token_provider(false)
    await assert.rejects(provision_cloud_tokens(f.root, account, zone, f.env, {}, denied.request), /API Tokens → Edit/)
    assert(denied.calls.every(call => !call.method))
    const allowed = token_provider()
    assert.deepEqual(await provision_cloud_tokens(f.root, account, zone, f.env, { dry_run: true }, allowed.request), ["site deployment token"])
    assert(allowed.calls.every(call => !call.method))
    assert(!existsSync(join(f.root, ".env")))
})

test("created credentials are saved once; deployment tokens cannot mint other tokens", async t => {
    const f = fixture(t), provider = token_provider()
    delete f.env.R2_ACCESS_KEY_ID; delete f.env.R2_SECRET_ACCESS_KEY
    await provision_cloud_tokens(f.root, account, zone, f.env, {}, provider.request)
    const created = provider.calls.filter(call => call.method === "POST")
    assert.equal(created.length, 2)
    const policies = JSON.parse(String(created[0].body)).policies
    assert(!JSON.stringify(policies).includes("user-write"))
    assert(JSON.stringify(policies).includes(account) && JSON.stringify(policies).includes(zone))
    const before = readFileSync(join(f.root, ".env"), "utf8")
    assert.equal(String(f.env.R2_SECRET_ACCESS_KEY).length, 64)
    await provision_cloud_tokens(f.root, account, zone, f.env, {}, provider.request)
    assert.equal(readFileSync(join(f.root, ".env"), "utf8"), before)
    assert.equal(provider.calls.filter(call => call.method === "POST").length, 2)
})

test("preflight inherits an unavailable deployed JWT and generates fresh keys only when absent", async t => {
    const f = fixture(t)
    const request = (async (input: string) => {
        const url = new URL(input), path = url.pathname
        const result = path.endsWith("/verify") ? { id: token_id, status: "active" }
            : path.endsWith(`/tokens/${token_id}`) ? { policies: [{ effect: "allow", resources: { "com.cloudflare.api.account.*": "*" }, permission_groups: write_permissions.flatMap(permission => permission.alternatives[0].map(id => ({ id }))) }] }
            : path.endsWith(`/accounts/${account}`) ? { id: account }
            : path.endsWith("/zones") ? [{ id: zone }]
            : path.endsWith("/settings") ? { bindings: f.bindings }
            : []
        return Response.json({ success: true, result })
    }) as typeof fetch
    const checked = await cloud_preflight(f.root, { ...config, deploy: { ...config.deploy, worker_name: "" } }, f.env, request, { inherit: true, persist: false })
    assert.deepEqual(checked.inherited_secrets, [])
    // Omit Durable Object inspection here so this test isolates binding inheritance.
    const real_config = { ...config, deploy: { ...config.deploy, worker_name: "worker" } }
    const checked_inherit = await cloud_preflight(f.root, real_config, f.env, request, { inherit: true })
    assert(checked_inherit.inherited_secrets?.includes("AUTH_JWT_SECRET"))
    assert.equal(f.env.AUTH_JWT_SECRET, undefined)
    assert(f.env.ORIGIN_HMAC_SECRET)
    await cloud_preflight(f.root, real_config, f.env, request, { inherit: true, rotate_jwt: true })
    assert.equal(Buffer.from(f.env.AUTH_JWT_SECRET!, "base64url").length, 32)
})

test("fresh authenticated setup identifies missing Google configuration without generating keys", async t => {
    const f = fixture(t)
    delete f.env.GOOGLE_CLIENT_ID; delete f.env.GOOGLE_CLIENT_SECRET
    const request = (async (input: string) => {
        const path = new URL(input).pathname
        if (path.endsWith("/settings")) return new Response(null, { status: 404 })
        const result = path.endsWith("/verify") ? { id: token_id, status: "active" }
            : path.endsWith(`/tokens/${token_id}`) ? { policies: [{ effect: "allow", resources: { "com.cloudflare.api.account.*": "*" }, permission_groups: write_permissions.flatMap(permission => permission.alternatives[0].map(id => ({ id }))) }] }
            : path.endsWith(`/accounts/${account}`) ? { id: account }
            : path.endsWith("/zones") ? [{ id: zone }] : []
        return Response.json({ success: true, result })
    }) as typeof fetch
    await assert.rejects(cloud_preflight(f.root, config, f.env, request, { inherit: true }), /human Google OAuth setup/)
    assert(!existsSync(join(f.root, ".env")))
    assert.equal(f.env.AUTH_JWT_SECRET, undefined)
    f.env.GOOGLE_CLIENT_ID = "client"; f.env.GOOGLE_CLIENT_SECRET = "private-google"
    await cloud_preflight(f.root, config, f.env, request, { inherit: true })
    assert.equal(Buffer.from(f.env.AUTH_JWT_SECRET!, "base64url").length, 32)
    const before = readFileSync(join(f.root, ".env"), "utf8")
    await cloud_preflight(f.root, config, f.env, request, { inherit: true })
    assert.equal(readFileSync(join(f.root, ".env"), "utf8"), before)
})

test("discovery preserves address records and Worker-managed DNS, including a separate front Worker", async t => {
    const f = fixture(t)
    f.data[`/accounts/${account}/workers/domains`] = [{id:"domain-id", hostname:"example.com", service:"origin_worker"}]
    f.data[`/zones/${zone}/dns_records`] = [{id:"managed",name:"example.com",type:"AAAA",content:"100::"},{id:"wildcard",name:"*.example.com",type:"A",content:"192.0.2.1",proxied:true,ttl:1}]
    const inventory = await discover_cloud(config, account, zone, f.env, f.request)
    assert.deepEqual(inventory.variables.site_custom_domains,{"example.com":"origin_worker"})
    assert.deepEqual(inventory.variables.site_dns_records,{"*.example.com":{type:"A",content:"192.0.2.1",proxied:true,ttl:1}})
    assert(!inventory.imports.some(item=>item.address==='cloudflare_dns_record.site["example.com"]'))
    assert(inventory.imports.some(item=>item.address==='cloudflare_workers_custom_domain.site["example.com"]'))
    f.data[`/zones/${zone}/workers/routes`]=[]
    await assert.rejects(discover_cloud(config,account,zone,f.env,f.request),/another Worker/)
})

test("node Access applications are adopted by exact hostname despite legacy display names",async t=>{
    const f=fixture(t), cfg={...config,servers:[{id:"home",roles:["api"]}]}
    f.data[`/accounts/${account}/cfd_tunnel`]=[]
    f.data[`/accounts/${account}/access/apps`]=[{id:"home-app",domain:"home-server.example.com",name:"Legacy home",type:"self_hosted",policies:[{id:"legacy-policy",precedence:1}]}]
    f.data[`/accounts/${account}/access/policies`]=[]
    f.data[`/accounts/${account}/access/service_tokens`]=[]
    f.data[`/zones/${zone}/dns_records`]=[{id:"legacy-home-dns",name:"home-server.example.com",type:"CNAME",content:"existing-home.cfargotunnel.com"}]
    const inventory=await discover_cloud(cfg,account,zone,f.env,f.request)
    assert.deepEqual(inventory.variables.node_dns_records,{home:"existing-home.cfargotunnel.com"})
    assert.deepEqual(inventory.variables.node_legacy_apps,{home:{name:"Legacy home",policies:[{id:"legacy-policy",precedence:1}]}})
    assert(inventory.imports.some(item=>item.address==='cloudflare_zero_trust_access_application.node["home"]'&&item.id===`accounts/${account}/home-app`))
    f.data[`/accounts/${account}/access/apps`]=[{id:"a",domain:"home-server.example.com"},{id:"b",domain:"home-server.example.com"}]
    await assert.rejects(discover_cloud(cfg,account,zone,f.env,f.request),/Ambiguous/)
})
