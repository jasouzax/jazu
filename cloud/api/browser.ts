/*
 * The hub's route for a browser's pages: GET /api/_/browser/pages/{page} and POST /api/_/browser/change.
 *
 * The hub works out the viewer's level for the computer (its node access, the same rule as the rest of the hub), signs the
 * request with the purpose `browser-page`, and forwards it to the browser node. The node checks the level again.
 * A level is never taken from the client.
 */
import type { worker_env } from "../router/index.ts"
import { read_session, valid_csrf } from "./auth.ts"
import { api_error, sign_origin } from "../security/headers.ts"
import { node_origin } from "./node_origin.ts"
import { add_access_headers } from "../repo/front.ts"
import { compute_actor, permitted_node } from "./node_access.ts"
import { browser_page_names } from "../../shared/browser/page_url.ts"

const computer_name = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
const node_name = /^[a-z0-9][a-z0-9-]{0,62}$/

export async function browser_route(request: Request, env: worker_env, upstream: typeof fetch = fetch): Promise<Response> {
    const url = new URL(request.url)
    const session = await read_session(request, env)
    const computer = url.searchParams.get("computer") ?? ""
    const node = url.searchParams.get("node")
    if (!computer_name.test(computer)) return api_error("invalid_computer", "Invalid computer", 400)
    if (node !== null && !node_name.test(node)) return api_error("invalid_node", "Invalid browser node", 400)
    const level = permitted_node(env, computer, compute_actor(session, env))
    if (!level) return api_error("not_found", "Not found", 404)
    if (!env.ORIGIN_HMAC_SECRET) return api_error("browser_offline", "Browser signing is unavailable", 503)
    const origin = node_origin(env, node ?? undefined)
    if (!origin) return api_error("browser_offline", "Browser node is unavailable", 503)

    let body: Record<string, unknown>
    if (request.method === "GET" && url.pathname.startsWith("/api/_/browser/pages/")) {
        const page = url.pathname.slice("/api/_/browser/pages/".length)
        if (!(browser_page_names as readonly string[]).includes(page) && page !== "index") return api_error("not_found", "Not found", 404)
        body = { computer, level, action: "read", page, query: url.searchParams.get("q") ?? undefined }
    } else if (request.method === "POST" && url.pathname === "/api/_/browser/change") {
        if (!session || !valid_csrf(request, session)) return api_error("forbidden", "Session and CSRF headers required", 403)
        const change = await request.json().catch(() => null)
        if (change === null || typeof change !== "object") return api_error("invalid_request", "Change is not JSON", 400)
        body = { computer, level, action: "change", change }
    } else return api_error("method_not_allowed", "Use GET for pages or POST for changes", 405)

    const target = new URL("/browser", origin)
    const payload = JSON.stringify(body)
    const headers = await sign_origin(new Request(target, { method: "POST", body: payload }), env.ORIGIN_HMAC_SECRET, "browser-page")
    headers.set("content-type", "application/json")
    add_access_headers(headers, env)
    return upstream(new Request(target, { method: "POST", headers, body: payload, redirect: "manual", signal: AbortSignal.timeout(20000) }))
}
