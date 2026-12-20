/* Secrets arrive only in the scoped process environment; IPC contains requests and public configuration. */
import { run_action } from "./run.ts"
import type { Process_Node } from "./schedule.ts"
import type { Invocation } from "./parse.ts"
import type { Loaded_Config } from "./config.ts"
import type { Editor_Build_Request } from "../server/editor/build.ts"

process.once("message", async (message: { node: Process_Node, invocation: Invocation, loaded: Loaded_Config, serve_url?: string, fingerprint?: string } | Editor_Build_Request) => {
    if ("type" in message && message.type === "editor-build") {
        const lost_parent = () => process.exit(1)
        process.once("disconnect", lost_parent)
        try {
            const result = await (await import("../server/editor/build.ts")).execute_editor_build(message)
            if (!process.connected) throw new Error("Editor listener disconnected")
            process.send?.({ type: "editor-build-result", result })
            process.exitCode = 0
        } catch (error) {
            if (process.connected) process.send?.({ type: "editor-build-result", error: error instanceof Error ? error.message : "Editor build failed" })
            process.exitCode = 1
        } finally { process.off("disconnect", lost_parent); if (process.connected) process.disconnect?.() }
        return
    }
    if (!("node" in message)) return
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
