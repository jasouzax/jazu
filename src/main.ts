#!/usr/bin/env node
/* Source bootstrap registers TSX before loading the action grammar. */
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { join } from "node:path"
try {
    // The GUI runtime is already compiled. Start it before asynchronous loader registration,
    // which can delay Electron's ready event on Windows.
    if (process.env.JAZU_GUI_PROCESS === "1" && process.versions.electron && process.type === "browser") createRequire(import.meta.url)(join(process.env.JAZU_GUI_RUNTIME!, "main.cjs")).launch_gui(process.env.JAZU_APP_URL!, process.env.JAZU_GUI_RUNTIME!)
    else if (process.env.JAZU_NODE_PROCESS === "1" && process.versions.electron && process.type === "browser") {
        // As with the GUI, finish the main module before awaiting Electron's ready event.
        // The synchronous loader retains each source module's native asset paths.
        createRequire(import.meta.url)("tsx/cjs/api").require("./server/browser/main.ts", import.meta.url).launch_browser()
    }
    else {
        const { register } = await import("tsx/esm/api")
        register({ tsconfig: fileURLToPath(new URL("../tsconfig.json", import.meta.url)) })
        if (process.env.JAZU_PROCESS_WORKER === "1" && process.channel) await import("./cli/worker.ts")
        else await (await import("./cli/run.ts")).run_cli(process.argv.slice(2))
    }
} catch (error) {
    console.error(error instanceof Error ? error.message : error)
    if (error && typeof error === "object" && "code" in error && ["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND"].includes(String(error.code))) console.error(process.versions.electron ? "Packaged dependency missing; rebuild the native jazu executable." : `Run npm ci once in ${fileURLToPath(new URL("../", import.meta.url))} before the first command.`)
    const code = error && typeof error === "object" && "code" in error && typeof error.code === "number" ? error.code : 1
    if (process.versions.electron && process.type === "browser") (await import("electron")).app.exit(code)
    else process.exitCode = code
}
