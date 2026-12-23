import { test } from "node:test"
import assert from "node:assert/strict"
import { createServer, type Server } from "node:http"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { browser_transport, parse_page_request } from "../../../../src/server/browser/http.ts"
import { sign_origin } from "../../../../shared/sign.ts"
import { history_for } from "../../../../src/server/browser/records_hub.ts"
import { records_directory } from "../../../../src/server/browser/page_api.ts"

const secret = "x".repeat(40)

async function serve(state: string): Promise<{ server: Server, url: string }> {
    const seen = new Map<string, number>()
    const server = createServer((incoming, outgoing) => {
        browser_transport(incoming, state, secret, seen).then(async response => {
            outgoing.writeHead(response.status, Object.fromEntries(response.headers))
            outgoing.end(Buffer.from(await response.arrayBuffer()))
        })
    })
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const address = server.address()
    return { server, url: `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/browser` }
}

async function post(url: string, body: unknown, client = "browser-page", signed = true, reuse?: Headers): Promise<{ status: number, json: Record<string, unknown> }> {
    const text = JSON.stringify(body)
    const request = new Request(url, { method: "POST", body: text })
    const headers = reuse ?? (signed ? await sign_origin(request, secret, client) : new Headers())
    const response = await fetch(url, { method: "POST", headers, body: text })
    return { status: response.status, json: await response.json() as Record<string, unknown> }
}

test("a signed read from the hub returns the records, and an unsigned or mislabelled request reads nothing", async () => {
    const state = await mkdtemp(path.join(tmpdir(), "jazu-http-"))
    await history_for(records_directory(state, "child")).visit("https://example.com/a", "A", 1)
    const { server, url } = await serve(state)
    try {
        const read = await post(url, { computer: "child", level: "read", action: "read", page: "history" })
        assert.equal(read.status, 200)
        assert.equal((read.json.entries as unknown[]).length, 1)
        assert.equal((await post(url, { computer: "child", level: "read", action: "read", page: "history" }, "browser-page", false)).status, 401)
        assert.equal((await post(url, { computer: "child", level: "read", action: "read", page: "history" }, "editor-owner")).status, 401)
    } finally { server.close() }
})

test("a request with no level reads nothing, and a read level cannot change records", async () => {
    const state = await mkdtemp(path.join(tmpdir(), "jazu-http-"))
    const entry = await history_for(records_directory(state, "child")).visit("https://example.com/a", "A", 1)
    const { server, url } = await serve(state)
    try {
        const none = await post(url, { computer: "child", level: null, action: "read", page: "history" })
        assert.deepEqual(none.json, { ok: false, reason: "forbidden" })
        const refused = await post(url, { computer: "child", level: "read", action: "change", change: { kind: "history_remove", id: entry!.id } })
        assert.equal(refused.status, 403)
        assert.equal((await history_for(records_directory(state, "child")).list()).length, 1)
    } finally { server.close() }
})

test("a replayed signed request is refused the second time", async () => {
    const state = await mkdtemp(path.join(tmpdir(), "jazu-http-"))
    const { server, url } = await serve(state)
    try {
        const text = JSON.stringify({ computer: "child", level: "read", action: "read", page: "index" })
        const headers = await sign_origin(new Request(url, { method: "POST", body: text }), secret, "browser-page")
        assert.equal((await fetch(url, { method: "POST", headers, body: text })).status, 200)
        assert.equal((await fetch(url, { method: "POST", headers, body: text })).status, 401)
    } finally { server.close() }
})

test("a malformed request is refused before anything runs", async () => {
    assert.equal(parse_page_request({ computer: "c", level: "root", action: "read", page: "history" }), null)
    assert.equal(parse_page_request({ computer: "c", level: "read", action: "change", change: { kind: "delete_everything" } }), null)
    assert.equal(parse_page_request({ computer: "c", level: "write", action: "change", change: { kind: "extension_enabled", id: "x" } }), null)
    assert.deepEqual(parse_page_request({ computer: "c", level: "write", action: "change", change: { kind: "history_clear" } }), { computer: "c", level: "write", action: "change", change: { kind: "history_clear" } })
})
