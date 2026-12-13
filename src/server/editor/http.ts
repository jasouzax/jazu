import type { IncomingMessage } from "node:http"
import type { Editor, Editor_Command } from "./index.ts"
import { verify_origin } from "../../../shared/sign.ts"
import { api_error } from "../../../shared/http.ts"

export async function editor_transport(incoming: IncomingMessage, editor: Editor, secret: string, seen: Map<string, number>): Promise<Response> {
    if (incoming.method !== "POST" || incoming.headers["x-jazu-client"] !== "editor-owner") return api_error("unauthorized", "Signed owner command required", 401)
    const chunks: Buffer[] = []; let size = 0
    incoming.setTimeout(15000, () => incoming.destroy())
    for await (const part of incoming) { size += part.length; if (size > 512 * 1024) return api_error("body_too_large", "Page content exceeds 512 KiB", 413); chunks.push(part) }
    incoming.setTimeout(0)
    const headers = new Headers()
    for (const [name, value] of Object.entries(incoming.headers)) if (typeof value === "string" && name.startsWith("x-jazu-")) headers.set(name, value)
    const request = new Request(`http://127.0.0.1${incoming.url}`, { method: "POST", headers, body: Buffer.concat(chunks) })
    if (!await verify_origin(request, secret, seen)) return api_error("unauthorized", "Invalid editor signature", 401)
    try {
        const input = await request.json() as Editor_Command
        const data = input?.action === "read" ? await editor.command(input) : input?.action === "status" ? editor.status(input.operation) : editor.submit(input)
        return Response.json({ data }, { headers: { "cache-control": "no-store" } })
    }
    catch (error) { return api_error("editor_failed", error instanceof Error ? error.message : "Content operation failed", 409) }
}
