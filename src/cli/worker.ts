/* Secrets arrive only in the scoped process environment; IPC contains requests and public configuration. */
import { run_action } from "./run.ts"
import type { Process_Node } from "./schedule.ts"
import type { Invocation } from "./parse.ts"
import type { Loaded_Config } from "./config.ts"

process.once("message", async (message: { node: Process_Node, invocation: Invocation, loaded: Loaded_Config, serve_url?: string, fingerprint?: string }) => {
    const { node, invocation, loaded } = message
    const finish = (code: number) => {
        // Let pending fetch/loader handles drain instead of forcing libuv shutdown on Windows.
        if (node.kind === "task") { process.exitCode = code; if (process.connected) process.disconnect?.() }
        else process.exit(code)
    }
    const ready = (url?: string, fingerprint?: string) => { if (process.connected) process.send?.({ type: "ready", ...(url ? { url } : {}), ...(fingerprint ? { fingerprint } : {}) }) }
    try {
        if (node.skip_make) node.request.values.skip_make = "true"
        if (node.target) node.request.values.node_target = node.target
        if (node.selected) node.request.values.node_selected = "true"
        if (message.serve_url) node.request.values.serve_url = message.serve_url
        if (message.fingerprint) node.request.values.tls_fingerprint = message.fingerprint
        await run_action(node.request, invocation, loaded.root, loaded, ready)
        if (process.exitCode) throw new Error("Action failed")
        if (node.kind === "task" || node.request.action === "gui") finish(0)
        else ready()
    } catch (error) { console.error(error instanceof Error ? error.message : "Action failed"); finish(1) }
})
