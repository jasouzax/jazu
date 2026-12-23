/* Start Electron on the same executable entry, with a scoped environment and the ready local serve endpoint. */
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import { once } from "node:events"
import { fileURLToPath } from "node:url"
import { dirname } from "node:path"
import { build_gui } from "../gui/build.ts"
import type { flags } from "../cli/config.ts"
import { electron_command } from "../cli/electron.ts"
import { local_accounts } from "./serve/accounts.ts"
import { serve_command, type Serve_Handle } from "./serve.ts"
import { save_origin_port, saved_origin_port } from "./gui_origin.ts"

// The desktop keeps its port between starts (see gui_origin.ts). A busy saved port falls back to a new one, with a warning.
async function desktop_server(root: string, flags: flags): Promise<Serve_Handle> {
    const saved = await saved_origin_port(root)
    const start = (port: string) => serve_command(root, { ...flags, static: false, editor: true, host: "127.0.0.1", port }, { native: true })
    let server: Serve_Handle
    try { server = await start(saved) }
    catch (error) {
        if (saved === "0") throw error
        console.warn(`[gui] saved port ${saved} is not available (${error instanceof Error ? error.message : String(error)}); the desktop starts on a new address, so computers saved under the old one are not shown`)
        server = await start("0")
    }
    await save_origin_port(root, new URL(server.url).port)
    return server
}

export async function gui_command(root: string, flags: flags, args: string[], ready: () => void = () => {}): Promise<void> {
    console.log("Preparing local desktop runtime")
    const directory = await build_gui(root)
    const secure_server = !flags.serve_url ? await desktop_server(root, flags) : undefined
    const origin = flags.serve_url ? String(flags.serve_url) : secure_server!.url.origin
    const env: NodeJS.ProcessEnv = { ...process.env, JAZU_GUI_PROCESS: "1", JAZU_GUI_RUNTIME: directory, JAZU_APP_URL: `${origin}/` }
    if (flags.login || local_accounts().length) env.JAZU_GUI_ACCOUNT_LOGIN = "1"
    else delete env.JAZU_GUI_ACCOUNT_LOGIN
    // gui debug / -gb: developer tools for the desktop window
    delete env.JAZU_GUI_DEBUG
    if (flags.debug) env.JAZU_GUI_DEBUG = "1"
    if(process.versions.electron)env.JAZU_HOST_PATH=dirname(dirname(process.execPath))
    delete env.JAZU_TLS_FINGERPRINT
    if (flags.tls_fingerprint) env.JAZU_TLS_FINGERPRINT = String(flags.tls_fingerprint)
    else if (secure_server?.fingerprint) env.JAZU_TLS_FINGERPRINT = secure_server.fingerprint
    delete env.ELECTRON_RUN_AS_NODE; delete env.JAZU_PROCESS_WORKER
    const executable = process.versions.electron ? process.execPath : createRequire(import.meta.url)("electron") as string
    const command = electron_command(executable, [
        // Chromium refuses to start as root with its sandbox enabled.
        ...(process.platform === "linux" && process.geteuid?.() === 0 ? ["--no-sandbox"] : []),
        fileURLToPath(new URL("../main.ts", import.meta.url)), ...args], env)
    const child = spawn(command.executable, command.args, { cwd: root, env, stdio: ["ignore", "inherit", "inherit", "ipc"], windowsHide: false })
    let readiness_error: Error | undefined
    child.on("message", (message: any) => {
        if(message?.type!=="ready")return
        if(message.visible!==true){readiness_error=new Error("The desktop window did not become visible");child.kill();return}
        ready()
    })
    try {
        const [code] = await once(child, "exit")
        if(readiness_error)throw readiness_error
        if (code !== 0) throw new Error(`Desktop exited ${code}`)
    } finally { await secure_server?.close() }
}
