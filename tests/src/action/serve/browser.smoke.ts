/* Actual Electron automation stays on the local emulated hub, with an isolated profile and no external site. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cloud_serve } from "../../../../src/action/serve/cloud.ts"
import { resolve_config } from "../../../../shared/config.ts"

test("local automation opens and closes an offline browser window without a deployed Worker", { timeout: 180000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-local-browser-")), out = join(root, "dist")
    mkdirSync(out); writeFileSync(join(out, "index.html"), "<!doctype html><title>Offline fixture</title><p>Local browser</p>")
    let server: Awaited<ReturnType<typeof cloud_serve>> | undefined, socket: any
    try {
        const identity = { subject: "host:test", username: "local", email: "local@localhost", name: "Local" }
        server = await cloud_serve(root, out, resolve_config({ base_url: "https://example.com" }), "127.0.0.1", 0, { browser: true, identity, verify_password: async () => true })
        const login = await server.miniflare.dispatchFetch("https://localhost/api/_/auth/host", { method: "POST", headers: { origin: "https://localhost", "content-type": "application/json", "x-jazu-work": "1" }, body: JSON.stringify({ username: "local", password: "synthetic" }) })
        assert.equal(login.status, 200)
        const cookie = login.headers.get("set-cookie")!.split(";")[0]
        const status = await server.miniflare.dispatchFetch("https://localhost/api/_/server", { headers: { cookie } })
        assert.equal((await status.json() as any).local_host, true)
        const response = await server.miniflare.dispatchFetch("https://localhost/api/_/server/ws", { headers: { cookie, origin: "https://localhost", upgrade: "websocket" } })
        assert.equal(response.status, 101)
        socket = response.webSocket!; socket.accept()
        const messages: any[] = []
        let video = false
        socket.addEventListener("message", (event: MessageEvent) => { if (typeof event.data === "string") messages.push(JSON.parse(event.data)); else video = true })
        const wait = async (predicate: (message: any) => boolean) => {
            const deadline = Date.now() + 15000
            while (!messages.some(predicate)) { assert(Date.now() < deadline, JSON.stringify(messages)); await new Promise(resolve => setTimeout(resolve, 20)) }
            return messages.find(predicate)
        }
        socket.send(JSON.stringify({ t: "auto_state" }))
        const host = await wait(message => message.t === "host_info")
        assert.equal(host.info.views, false)
        assert.equal(host.info.platform, process.platform)
        socket.send(JSON.stringify({ t: "site_open", key: "offline", url: server.url.origin }))
        const added = await wait(message => message.t === "window_added")
        assert.equal(added.window.script, "site:offline")
        socket.send(JSON.stringify({ t: "feed_watch", id: added.window.id, max_width: 320, audio: false }))
        const frameDeadline = Date.now() + 15000
        while (!video) { assert(Date.now() < frameDeadline, "The hosted browser produced no video frame"); await new Promise(resolve => setTimeout(resolve, 20)) }
        socket.send(JSON.stringify({ t: "window_close", id: added.window.id }))
        await wait(message => message.t === "window_removed")
        socket.send(JSON.stringify({ t: "pty_open", id: 77, cols: 80, rows: 24, cwd: root }))
        await wait(message => message.t === "pty_out" && message.id === 77)
        const command = process.platform === "win32" ? "Write-Output ('LOCAL'+'PTY'); exit 3\r" : "printf 'LOCAL%s\\n' PTY; exit 3\n"
        socket.send(JSON.stringify({ t: "pty_input", id: 77, data: Buffer.from(command).toString("base64") }))
        const ended = await wait(message => message.t === "pty_exit" && message.id === 77)
        assert.equal(ended.code, 3)
        assert.match(messages.filter(message => message.t === "pty_out" && message.id === 77).map(message => Buffer.from(message.data, "base64").toString()).join(""), /LOCALPTY/)
        assert(existsSync(join(root, ".server/serve/browser/user_data/Default")))
        assert(!existsSync(join(root, ".server/browser")))
    } finally { socket?.close(); await server?.close(); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }) }
})
