/* Project Git tokens are opaque, short lived and invalidated by any membership revision. */
import { auth_hash } from "../api/auth.ts"
import { resource_catalog, resource_revision } from "../api/resource_policy.ts"
import { resource_rights, is_resource_owner } from "../../shared/resource_access.ts"
import type { Work_Env } from "../api/work.ts"
export async function resource_git(
    request: Request,
    env: Work_Env,
    id: string,
    write: boolean
): Promise<null | { node: string; subject: string; role: "read" | "write" | "owner" } | false> {
    const catalog = await resource_catalog(env),
        resources = catalog.resources.filter((resource) => resource.project === id)
    if (!resources.length) return null
    if (resources.length !== 1) return false
    const resource = resources[0],
        basic = request.headers.get("authorization")?.match(/^Basic ([A-Za-z0-9+/=]+)$/i)
    let username = "",
        token = ""
    try {
        if (basic) {
            const decoded = atob(basic[1]),
                colon = decoded.indexOf(":")
            username = decoded.slice(0, colon)
            token = decoded.slice(colon + 1)
        }
    } catch {
        return false
    }
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false
    const row = await env
        .DB!.prepare(
            "SELECT t.subject FROM resource_tokens t JOIN auth_users u ON u.subject = t.subject LEFT JOIN auth_accounts a ON a.subject = t.subject WHERE t.token_hash = ? AND t.username = ? AND t.resource = ? AND t.policy_revision = ? AND t.expires_at > ? AND (a.subject IS NULL OR a.disabled = 0) AND (SELECT count(*) FROM auth_passkeys k WHERE k.subject = t.subject) >= ?"
        )
        .bind(
            await auth_hash(token),
            username,
            resource.key,
            await resource_revision(resource),
            Date.now(),
            resource.passkeys
        )
        .first<{ subject: string }>()
    if (!row) return false
    const actor = { subject: row.subject, ...(row.subject.startsWith("jazu:") ? { account: username } : {}) },
        rights = resource_rights(resource.policy, actor)
    if (write ? !rights.write : !rights.read) return false
    return {
        node: resource.node,
        subject: row.subject,
        role: is_resource_owner(resource.policy, actor) ? "owner" : rights.write ? "write" : "read"
    }
}
