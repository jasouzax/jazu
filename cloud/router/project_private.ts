/** Serve a private project to a signed-in member from the Editor node, only where the static site has nothing.
 * Every refusal returns null, so the caller answers exactly as it does for a project that never existed. */
import { read_session } from "../api/auth.ts"
import { node_origin } from "../api/node_origin.ts"
import { sign_origin } from "../security/headers.ts"
import type { worker_env } from "./index.ts"

const route = /^(?:\/([a-z]{2,3}(?:-[A-Za-z0-9]+)?))?\/projects\/([A-Za-z0-9_-]{1,64})\/?$/

export async function private_project_route(request: Request, env: worker_env, upstream: (request: Request) => Promise<Response> = fetch): Promise<Response | null> {
    const found = request.method === "GET" && route.exec(new URL(request.url).pathname)
    if (!found || !env.ORIGIN_HMAC_SECRET) return null
    try {
        const session = await read_session(request, env)
        if (!session || session.passkey_pending) return null
        const owner = session.role === "owner"
        const body = JSON.stringify({ action: "view", target: "project", project: found[2], path: `/projects/${found[2]}`, lang: found[1] ?? "", editor_user: session.subject,
            ...(owner ? {} : { viewer: { email: session.email!.toLowerCase(), account: !!session.account } }) })
        const nodes = new Set([node_origin(env), ...Object.values(JSON.parse(env.NODE_ORIGINS || "{}") as Record<string, string>)])
        for (const origin of nodes) {
            if (!origin) continue
            const target = new URL("/editor", origin)
            if (target.protocol !== "https:" && target.hostname !== "127.0.0.1") continue
            const headers = await sign_origin(new Request(target, { method: "POST", body }), env.ORIGIN_HMAC_SECRET, owner ? "editor-owner" : "editor-member")
            const response = await upstream(new Request(target, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(10000) })).catch(() => null)
            if (response?.status !== 200) continue
            const html = (await response.json() as { data?: { html?: unknown } }).data?.html
            if (typeof html === "string") return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", vary: "Cookie", "x-robots-tag": "noindex, nofollow", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:" } })
        }
    } catch { return null }
    return null
}
