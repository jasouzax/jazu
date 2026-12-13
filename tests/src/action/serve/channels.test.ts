import { test } from "node:test"
import assert from "node:assert/strict"
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WebSocketServer } from "ws"
import { local_channels } from "../../../../src/action/serve/node.ts"

test("an automation browser timeout falls back to connected headless channels", async context => {
    const root = await mkdtemp(join(tmpdir(), "jazu-channel-fallback-"))
    const sockets = new WebSocketServer({ host: "127.0.0.1", port: 0 })
    let channels: Awaited<ReturnType<typeof local_channels>> | undefined
    const warnings: string[] = []
    context.mock.method(console, "warn", (message: string) => warnings.push(message))
    try {
        await once(sockets, "listening")
        const connected = once(sockets, "connection")
        const origin = new URL(`http://127.0.0.1:${(sockets.address() as { port: number }).port}`)
        channels = await local_channels(root, origin, "s".repeat(32), true, async () => { throw new Error("Local automation browser did not become ready within 120 seconds (waiting for Electron)") })
        const [socket, request] = await connected
        assert.equal(new URL(request.url, origin).pathname, "/api/_/server/agent")
        assert.equal(socket.readyState, 1)
        assert.match(warnings[0], /continuing with file and terminal channels.*waiting for Electron/)
    } finally {
        await channels?.close()
        for (const socket of sockets.clients) socket.terminate()
        await new Promise<void>(resolve => sockets.close(() => resolve()))
        await rm(root, { recursive: true, force: true })
    }
})

test("a ready automation browser remains the channel owner", async () => {
    let closed = false
    const browser = { async close() { closed = true } }
    const channels = await local_channels(process.cwd(), new URL("http://127.0.0.1"), "s".repeat(32), true, async () => browser)
    assert.equal(channels, browser)
    await channels.close()
    assert.equal(closed, true)
})
