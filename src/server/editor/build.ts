/** Keep compilation out of the HTTP listener, including cold-cache/full-build fallbacks. */
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { load_config } from "../../../shared/config.ts"
import { action_environment } from "../../cli/config.ts"
import { stop_tree } from "../../cli/schedule/process.ts"

export type Editor_Build_Result = { targeted?: boolean, fallback?: string, pages: number, skipped: number, worker_pid?: number }
export type Editor_Build_Request = { type: "editor-build", root: string, out: string, file: string, baseline: string, overlay?: [string, string | null][] }

export async function editor_build(root: string, out: string, file: string, baseline: string, overlay?: ReadonlyMap<string, string | null>): Promise<Editor_Build_Result> {
    const settings = await load_config(root)
    const environment = action_environment("make", { root, settings, private_values: {}, overrides: {} })
    environment.JAZU_PROCESS_WORKER = "1"
    if (process.versions.electron) environment.ELECTRON_RUN_AS_NODE = "1"
    const entry = fileURLToPath(new URL("../../main.ts", import.meta.url))
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [entry, "--worker"], { cwd: root, env: environment, windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "ignore", "pipe", "ipc"] })
        let result: Editor_Build_Result | undefined, failure = "", stderr = "", finished = false
        const finish = (error?: Error) => { if (finished) return; finished = true; clearTimeout(timer); error ? reject(error) : resolve(result!) }
        const timer = setTimeout(() => { if (child.pid) void stop_tree(child.pid); finish(new Error("Editor build exceeded fifteen minutes")) }, 15 * 60_000)
        child.stderr?.on("data", bytes => { stderr = (stderr + bytes.toString()).slice(-16384) })
        child.on("message", (message: any) => {
            if (message?.type !== "editor-build-result") return
            if (message.error) failure = String(message.error).slice(0, 4096)
            else if (message.result && Number.isInteger(message.result.pages) && Number.isInteger(message.result.skipped) && message.result.worker_pid === child.pid) result = message.result
        })
        child.once("error", error => finish(error))
        child.once("exit", code => finish(code === 0 && result && !failure ? undefined : new Error(failure || stderr.trim() || `Editor build process exited (${code ?? "signal"})`)))
        child.send({ type: "editor-build", root, out, file, baseline, ...(overlay ? { overlay: [...overlay] } : {}) } satisfies Editor_Build_Request, error => { if (error) { if (child.pid) void stop_tree(child.pid); finish(error) } })
    })
}

/** Private CLI-worker entry; requests contain paths, never owner cookies or private environment values. */
export async function execute_editor_build(request: Editor_Build_Request): Promise<Editor_Build_Result> {
    if (request.overlay) {
        const { build_site } = await import("../../../engine/build/build.ts")
        const result = await build_site({ root: request.root, out: request.out, baseline_out: request.baseline, mode: "production", force: false, only_check: false, build_date: new Date(), source_overlay: new Map(request.overlay) })
        return { targeted: false, pages: result.pages, skipped: result.skipped, worker_pid: process.pid }
    }
    const { run_build } = await import("../../action/make.ts")
    const result = await run_build(request.root, { on: request.file, out: request.out, baseline_out: request.baseline }, false)
    return { targeted: result.targeted === true, ...(result.fallback ? { fallback: result.fallback } : {}), pages: result.pages, skipped: result.skipped, worker_pid: process.pid }
}
