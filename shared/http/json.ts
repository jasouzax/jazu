/* Bound streamed JSON before decoding; callers keep their own authorization and CSRF checks. */
export async function bounded_json(request: Request, limit = 16384): Promise<Record<string, any>> {
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw Error("Expected application/json")
    const reader = request.body?.getReader()
    if (!reader) throw Error("Missing body")
    const chunks: Uint8Array[] = []
    let length = 0
    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            length += value.length
            if (length > limit) throw Error("Body too large")
            chunks.push(value)
        }
    } finally {
        await reader.cancel().catch(() => {})
    }
    const bytes = new Uint8Array(length)
    let offset = 0
    for (const chunk of chunks) {
        bytes.set(chunk, offset)
        offset += chunk.length
    }
    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("Expected JSON object")
    return data
}
