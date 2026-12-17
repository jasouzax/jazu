/* One bootstrap credential can mint site-scoped deployment and R2 credentials; values stay private. */
import { createHash } from "node:crypto"
import { cloud_api, Cloud_Error } from "./api.ts"
import { write_permissions } from "./permissions.ts"
import { persist_generated } from "./preflight.ts"

type Group = { id: string, name: string, scopes?: string[] }
type Policy = { effect: string, resources: Record<string, unknown>, permission_groups: Group[] }
export async function provision_cloud_tokens(root: string, account: string, zone: string, env: NodeJS.ProcessEnv, options: { dry_run?: boolean } = {}, request: typeof fetch = fetch): Promise<string[]> {
    const need_deploy = !env.JAZU_DEPLOY_API_TOKEN
    const need_r2 = !(env.R2_ACCESS_KEY_ID || env.TF_VAR_r2_access_key_id) && !(env.R2_SECRET_ACCESS_KEY || env.TF_VAR_r2_secret_access_key)
    if (!need_deploy && !need_r2) return []
    const api = cloud_api(env.CLOUDFLARE_API_TOKEN!, request)
    let base = `/accounts/${account}/tokens`, kind = "account"
    let verified: { id: string, status: string }
    try { verified = await api.result(`${base}/verify`, "bootstrap account token") }
    catch (error) { if (!(error instanceof Cloud_Error) || ![401, 403].includes(error.status)) throw error; base = "/user/tokens"; kind = "user"; verified = await api.result(`${base}/verify`, "bootstrap user token") }
    if (verified.status !== "active") throw new Error("The bootstrap token is not active")
    const details = await api.result<{ policies: Policy[] }>(`${base}/${verified.id}`, "bootstrap token policy")
    const groups = await api.result<Group[]>(`${base}/permission_groups`, "token permission groups")
    const find = (name: string, scope = kind) => {
        const candidates = groups.filter(group => group.name === name && (!group.scopes || group.scopes.includes(`com.cloudflare.api.${scope}`)))
        if (candidates.length !== 1) throw new Error(`Cannot identify Cloudflare ${name}; token creation stopped`)
        return { id: candidates[0].id }
    }
    const write_name = kind === "user" ? "API Tokens Write" : "Account API Tokens Write", write = find(write_name)
    const resource = kind === "user" ? "com.cloudflare.api.user." : "com.cloudflare.api.account."
    const matches = details.policies.filter(policy => Object.keys(policy.resources).some(key => key.startsWith(resource)) && policy.permission_groups.some(group => group.id === write.id))
    if (!matches.some(policy => policy.effect === "allow") || matches.some(policy => policy.effect === "deny")) throw new Error(`Automatic token provisioning requires ${kind === "user" ? "User → API Tokens → Edit" : "Account → Account API Tokens → Edit"} on the bootstrap token. Existing resources and credentials were preserved.`)
    const pending = [...(need_deploy ? ["site deployment token"] : []), ...(need_r2 ? ["R2 storage token"] : [])]
    if (options.dry_run) return pending
    const save = async (suffix: string, policies: unknown[], names: (id: string, value: string) => Record<string, string>) => {
        const created = await api.result<{ id: string, value: string }>(base, `create ${suffix} token`, { method: "POST", body: JSON.stringify({ name: `jazu-${zone.slice(0, 8)}-${suffix}`, policies }) })
        if (!created.id || !created.value) throw new Error(`Cloudflare did not return the new ${suffix} credential`)
        try { persist_generated(root, names(created.id, created.value), env) }
        catch (error) {
            try { await api.result(`${base}/${created.id}`, "revoke unrecorded token", { method: "DELETE" }) } catch { throw new Error(`Could not save or revoke the new ${suffix} token; revoke jazu-${zone.slice(0, 8)}-${suffix} in Cloudflare before retrying`) }
            throw error
        }
    }
    const account_resources = { [`com.cloudflare.api.account.${account}`]: "*" }, zone_resources = { [`com.cloudflare.api.account.zone.${zone}`]: "*" }
    if (need_deploy) {
        const read = find(kind === "user" ? "API Tokens Read" : "Account API Tokens Read")
        const user_resources = Object.assign({}, ...details.policies.filter(policy => policy.effect === "allow").map(policy => Object.fromEntries(Object.entries(policy.resources).filter(([key]) => key.startsWith(resource)))))
        await save("deploy", [
            { effect: "allow", resources: account_resources, permission_groups: [...write_permissions.filter(permission => permission.scope === "account").map(permission => ({ id: permission.alternatives[0][0] })), find("D1 Read", "account"), find("Workers KV Storage Read", "account")] },
            { effect: "allow", resources: zone_resources, permission_groups: write_permissions.filter(permission => permission.scope === "zone").map(permission => ({ id: permission.alternatives[0][0] })) },
            { effect: "allow", resources: kind === "user" ? user_resources : account_resources, permission_groups: [read] },
        ], (id, value) => ({ JAZU_DEPLOY_TOKEN_ID: id, JAZU_DEPLOY_API_TOKEN: value }))
    }
    if (need_r2) await save("r2", [{ effect: "allow", resources: account_resources, permission_groups: [{ id: write_permissions.find(permission => permission.name === "Workers R2 Storage Write")!.alternatives[0][0] }] }], (id, value) => ({ R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: createHash("sha256").update(value).digest("hex") }))
    return pending
}
