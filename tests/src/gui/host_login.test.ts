import { test } from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { readFile } from "node:fs/promises"
import { build } from "esbuild"

for (const local of [false, true]) test(`${local ? "local account" : "root"} IPC rejects unauthenticated renderer messages before invoking device operations`, async () => {
    const key = Symbol.for("jazu:test:root-ipc"), ipc = new EventEmitter()
    let role = "owner", signed_in = false, unavailable = false, devices = 0, spawns = 0, lookups = 0
    const state = { ipc, spawn() { spawns++; throw new Error("Unexpected shell spawn") }, desktop: async (request: { op: string }) => { if (request.op === "environment") return { session: local }; devices++; return { ok: true } } }
    ;(globalThis as any)[key] = state
    const bundle = await build({
        stdin: { contents: 'export { attach_host } from "./src/gui/host/ipc.ts"', resolveDir: process.cwd() },
        bundle: true, write: false, platform: "node", format: "esm",
        define: { "process.versions.electron": '"test"', "process.geteuid": "root_uid", "process.env.JAZU_GUI_SESSION": local ? '"1"' : '""', "process.env.JAZU_GUI_ACCOUNT_LOGIN": local ? '"1"' : '""' },
        plugins: [{ name: "fake-native-boundary", setup(build) {
            build.onResolve({ filter: /^(electron|node:child_process)$/ }, args => ({ path: args.path, namespace: "native-test" }))
            build.onResolve({ filter: /^\.\/desktop\.ts$/ }, () => ({ path: "desktop", namespace: "native-test" }))
            build.onResolve({ filter: /browser\.ts$/ }, () => ({ path: "browser", namespace: "native-test" }))
            build.onResolve({ filter: /^\.\/views\.ts$/ }, args => /src[\\/]gui[\\/]host[\\/]ipc\.ts$/.test(args.importer) ? { path: "views", namespace: "native-test" } : null)
            build.onLoad({ filter: /.*/, namespace: "native-test" }, args => ({ contents: `const state = globalThis[Symbol.for("jazu:test:root-ipc")]; ${args.path === "electron" ? "export const ipcMain = state.ipc" : args.path === "browser" ? "export const browser_profile = () => ({}); export const inherit_browser_profile = async () => {}" : args.path === "views" ? "export const host_views = () => ({ receive: () => false, detach() {}, dispose() {} })" : args.path === "desktop" ? "export const desktop_service = () => state.desktop" : "export const spawn = state.spawn"}` }))
            build.onLoad({ filter: /src[\\/]gui[\\/]host[\\/]ipc\.ts$/ }, async args => ({ contents: `const root_uid = () => ${local ? "undefined" : "0"};\n` + await readFile(args.path, "utf8"), loader: "ts" }))
        } }],
    })
    const { attach_host } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"))
    const window = new EventEmitter() as any, contents = new EventEmitter() as any, frame = { url: "https://localhost/desk" }
    contents.mainFrame = frame
    contents.session = { fetch: async () => { lookups++; return unavailable ? new Response(null, { status: 503 }) : Response.json({ host_login: true, user: signed_in ? { role } : null }) } }
    window.webContents = contents; window.isDestroyed = () => false
    const request = (message: unknown) => new Promise<any>(resolve => {
        contents.send = (_channel: string, reply: unknown) => resolve(reply)
        ipc.emit("jazu-host", { sender: contents, senderFrame: frame }, message)
    })
    try {
        attach_host(window, "https://localhost", ".cache/gui")
        const environment = await request({ type: "desktop", id: 10, request: { op: "environment", path: "/private", user: "owner" } })
        assert.deepEqual(environment.result, { session: local })
        assert.equal(lookups, 0); assert.equal(devices, 0); assert.equal(spawns, 0)
        let replies = 0
        contents.send = () => { replies++ }
        for (const senderFrame of [{ url: "https://localhost/other" }, { url: "https://external.test" }]) ipc.emit("jazu-host", { sender: contents, senderFrame }, { type: "desktop", id: 11, request: { op: "environment" } })
        ipc.emit("jazu-host", { sender: {}, senderFrame: frame }, { type: "desktop", id: 11, request: { op: "environment" } })
        assert.equal(replies, 0)
        assert.equal((await request({ type: "hello" })).type, "host_error")
        assert.equal((await request({ type: "desktop", id: 1, request: { op: "info" } })).error.code, "EACCES")
        assert.equal(devices, 0); assert.equal(spawns, 0)
        signed_in = true; role = "client"
        assert.equal((await request({ type: "desktop", id: 2, request: { op: "info" } })).error.code, "EACCES")
        role = "owner"
        assert.deepEqual((await request({ type: "desktop", id: 2, request: { op: "info" } })).result, { ok: true })
        assert.equal(devices, 1)
        signed_in = false
        assert.equal((await request({ type: "desktop", id: 3, request: { op: "info" } })).error.code, "EACCES")
        signed_in = true; unavailable = true
        assert.equal((await request({ type: "desktop", id: 4, request: { op: "info" } })).error.code, "EACCES")
        assert.equal(devices, 1); assert.equal(spawns, 0); assert.equal(lookups, 6)
    } finally { window.emit("closed"); delete (globalThis as any)[key] }
})
