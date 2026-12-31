/** Serve a private project to a signed-in member from the Editor node, only where the static site has nothing.
 * Every refusal returns null, so the caller answers exactly as it does for a project that never existed. */
import { read_session } from "../api/auth.ts"
import { node_origin } from "../api/node_origin.ts"
import { sign_origin } from "../security/headers.ts"
import { resource_catalog } from "../api/resource_policy.ts"
import { compute_actor } from "../api/node_access.ts"
import { passkey_access } from "../../shared/node_access.ts"
import { resource_rights } from "../../shared/resource_access.ts"
import { add_access_headers } from "../repo/front.ts"
import type { worker_env } from "./index.ts"

const route = /^(?:\/([a-z]{2,3}(?:-[A-Za-z0-9]+)?))?\/(projects|notes)\/([A-Za-z0-9_-]{1,64}(?:\/[A-Za-z0-9_-]{1,64})*)\/?$/

export async function private_project_route(request: Request, env: worker_env, upstream: (request: Request) => Promise<Response> = fetch): Promise<Response | null> {
    const found = request.method === "GET" && route.exec(new URL(request.url).pathname)
    if (!found || !env.ORIGIN_HMAC_SECRET) return null
    try {
        const session = await read_session(request, env)
        if (!session || session.passkey_pending) return null
        const owner = session.role === "owner"
        const kind = found[2] === "notes" ? "note" : "project", id = found[3]
        if (kind === "project" && id.includes("/")) return null
        const resources = kind === "project" ? (await resource_catalog(env)).resources.filter(resource => resource.project === id) : []
        if (resources.length > 1) return null
        const resource = resources[0], actor = compute_actor(session, env)
        if (resource && (!passkey_access(resource.passkeys, actor) || !resource_rights(resource.policy, actor).read)) return null
        const body = JSON.stringify({ action: "view", target: "project", project: id, kind, path: `/${found[2]}/${id}`, lang: found[1] ?? "", editor_user: session.subject,
            ...(resource ? { resource: { project: resource.project, subject: session.subject, read: true, write: resource_rights(resource.policy, actor).write } }
                : owner ? {} : { viewer: { email: session.email!.toLowerCase(), account: !!session.account || session.subject.startsWith("host:") } }) })
        // A managed project has exactly one authority. Never probe another node after its refusal or outage.
        const nodes = resource ? [node_origin(env, resource.node)] : new Set([node_origin(env, "personal"), ...Object.keys(JSON.parse(env.NODE_ORIGINS || "{}")).map(id => node_origin(env, id))])
        for (const origin of nodes) {
            if (!origin) continue
            const target = new URL("/editor", origin)
            if (target.protocol !== "https:" && target.hostname !== "127.0.0.1") continue
            const headers = await sign_origin(new Request(target, { method: "POST", body }), env.ORIGIN_HMAC_SECRET, resource ? "editor-resource" : owner ? "editor-owner" : "editor-member")
            add_access_headers(headers, env)
            const response = await upstream(new Request(target, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(10000) })).catch(() => null)
            if (response?.status !== 200) continue
            const html = (await response.json() as { data?: { html?: unknown } }).data?.html
            if (typeof html === "string") return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", vary: "Cookie", "x-robots-tag": "noindex, nofollow", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:" } })
        }
    } catch { return null }
    return null
}
