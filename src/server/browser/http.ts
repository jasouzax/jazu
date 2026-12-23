/*
 * The browser node's signed endpoint: the hub forwards a page request here, signed with the purpose `browser-page`.
 *
 * Entities
 *   browser_transport   verifies the signature and the purpose, bounds the body, checks the shape of the request, then runs
 *                       handle_page_request, which checks the level again on the node
 *
 * Rules
 *   Nothing is read or changed for an unsigned, replayed, wrongly labelled or malformed request.
 *   Internal failures return a generic message; only the known refusals (forbidden, invalid computer name) are described.
 */
import type { IncomingMessage } from "node:http"
import type { Compute_Access } from "../../../shared/node_access.ts"
import { api_error } from "../../../shared/http.ts"
import { verify_origin } from "../../../shared/sign.ts"
import { handle_page_request, type Page_Request } from "./page_api.ts"
import type { Page_Change } from "./page_data.ts"

const max_body = 64 * 1024
const levels: readonly (Compute_Access | null)[] = [null, "read", "write", "control"]
const change_kinds = ["history_remove", "history_clear", "download_remove", "extension_enabled", "extension_remove"]

export function parse_page_request(input: unknown): Page_Request | null {
    if (typeof input !== "object" || input === null) return null
    const body = input as Record<string, unknown>
    if (typeof body.computer !== "string" || !levels.includes(body.level as Compute_Access | null)) return null
    const common = { computer: body.computer, level: body.level as Compute_Access | null }
    if (body.action === "read") {
        if (typeof body.page !== "string" || body.page.length > 16) return null
        if (body.query !== undefined && (typeof body.query !== "string" || body.query.length > 200)) return null
        return { ...common, action: "read", page: body.page, query: body.query as string | undefined }
    }
    if (body.action === "change") {
        const change = body.change as Record<string, unknown> | undefined
        if (typeof change !== "object" || change === null || typeof change.kind !== "string" || !change_kinds.includes(change.kind)) return null
        if (change.kind === "history_clear") return { ...common, action: "change", change: { kind: "history_clear" } }
        if (typeof change.id !== "string" || change.id.length > 128) return null
        if (change.kind === "extension_enabled") {
            if (typeof change.enabled !== "boolean") return null
            return { ...common, action: "change", change: { kind: "extension_enabled", id: change.id, enabled: change.enabled } }
        }
        return { ...common, action: "change", change: { kind: change.kind, id: change.id } as Page_Change }
    }
    return null
}

export async function browser_transport(incoming: IncomingMessage, state_root: string, secret: string, seen: Map<string, number>): Promise<Response> {
    if (incoming.method !== "POST" || incoming.headers["x-jazu-client"] !== "browser-page") return api_error("unauthorized", "Signed browser request required", 401)
    const chunks: Buffer[] = []
    let size = 0
    incoming.setTimeout(15000, () => incoming.destroy())
    for await (const part of incoming) {
        size += part.length
        if (size > max_body) return api_error("body_too_large", "Browser request exceeds 64 KiB", 413)
        chunks.push(part)
    }
    incoming.setTimeout(0)
    const headers = new Headers()
    for (const [name, value] of Object.entries(incoming.headers)) if (typeof value === "string" && name.startsWith("x-jazu-")) headers.set(name, value)
    const request = new Request(`http://127.0.0.1${incoming.url}`, { method: "POST", headers, body: Buffer.concat(chunks) })
    if (!await verify_origin(request, secret, seen)) return api_error("unauthorized", "Invalid browser signature", 401)
    let input: unknown
    try { input = await request.json() }
    catch { return api_error("invalid_request", "Browser request is not JSON", 400) }
    const parsed = parse_page_request(input)
    if (!parsed) return api_error("invalid_request", "Invalid browser request", 400)
    try {
        return Response.json(await handle_page_request(state_root, parsed), { headers: { "cache-control": "no-store" } })
    } catch (error) {
        const message = error instanceof Error ? error.message : ""
        if (message === "Invalid computer name") return api_error("invalid_computer", message, 400)
        if (message === "Not allowed to change this browser page") return api_error("forbidden", message, 403)
        return api_error("browser_failed", "Browser request failed", 500)
    }
}
