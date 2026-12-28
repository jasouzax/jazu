/* Only the pinned top-level localhost document may own a native host; reloads end its shells. */
import { ipcMain, type BrowserWindow } from "electron"
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { join } from "node:path"
import { Frame_Reader, encode_frame } from "../../../shared/host/frame.ts"
import { parse_request } from "../../../shared/host/protocol.ts"
import { parse_desktop_request } from "../../../shared/host/desktop.ts"
import { desktop_service } from "./desktop.ts"
import { create_host_fs, host_layout } from "../../../shared/host/computer.ts"
import { has_automation, host_agent, navigation_detaches } from "./agent.ts"
import { browser_profile, inherit_browser_profile } from "../browser.ts"
import { host_views } from "./views.ts"
import { authenticated_host, host_login_required } from "../../../shared/host/login.ts"

export function attach_host(window: BrowserWindow, origin: string, directory: string): void {
    let host: ChildProcessWithoutNullStreams | null = null
    const files = create_host_fs(host_layout(process.platform, process.env.JAZU_APP_ROOT))
    const agent = host_agent(window, directory, files, undefined, async (computer, parent) => {
        if (computer && parent) await inherit_browser_profile(computer, parent)
        return browser_profile(computer)
    })
    const views = host_views(window, files)
    const desktop = desktop_service(window, files, has_automation(directory), join(directory, "bridge.py"))
    const required = process.env.JAZU_GUI_ACCOUNT_LOGIN === "1" || host_login_required(Boolean(process.versions.electron), process.geteuid?.())
    // Share only an in-flight lookup so overlapping input frames resume in arrival order.
    let authorizing: Promise<boolean> | undefined
    const authorize = () => authorizing ??= authenticated_host(() => window.webContents.session.fetch(`${origin}/api/_/session?fresh=1`, { credentials: "include", cache: "no-store", signal: AbortSignal.timeout(5000) })).finally(() => { authorizing = undefined })
    let generation = 0, active = 0
    const send = (message: unknown) => { if (!window.isDestroyed()) window.webContents.send("jazu-host", message) }
    const close = () => { generation++; host?.stdin.end(); host = null }
    const receive = async (event: Electron.IpcMainEvent, message: unknown) => {
        if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || new URL(event.senderFrame.url).origin !== origin) return
        const public_request = message as { type?: string, id?: number, request?: { op?: string } }
        // Mode and IPC liveness belong to the window, not its account. No OS capability is granted.
        if (public_request?.type === "desktop" && public_request.request?.op === "environment") {
            if (!Number.isSafeInteger(public_request.id) || public_request.id! < 1) return
            const result = await desktop(parse_desktop_request(public_request.request))
            send({ type: "desktop_result", id: public_request.id, result })
            return
        }
        if (required) {
            if (active >= 32) return
            const epoch = generation
            active++
            let allowed: boolean
            try { allowed = await authorize() } finally { active-- }
            if (epoch !== generation || window.isDestroyed()) return
            if (!allowed) {
                close()
                const value = message as { type?: string, id?: number }
                if (value?.type === "desktop") send({ type: "desktop_result", id: value.id, error: { message: "Host login required", code: "EACCES" } })
                else send({ type: "host_error", message: "Host login required" })
                return
            }
        }
        try {
            const value = message as { type?: string, id?: number, request?: unknown }
            if (value?.type === "desktop") {
                if (!Number.isSafeInteger(value.id) || value.id! < 1 || active >= 32) return
                const epoch = generation
                active++
                void desktop(value.request).then(result => { if (epoch === generation) send({ type: "desktop_result", id: value.id, result }) }, error => { if (epoch === generation) send({ type: "desktop_result", id: value.id, error: { message: error.message, code: error.code || "EIO" } }) }).finally(() => active--)
                return
            }
            if (value?.type === "view") { if (!views.receive(message)) send({ type: "view_error", id: 0, message: "Invalid browser view request" }); return }
            if (value?.type === "agent") { if (!agent.receive(message)) send({ type: "agent_error", message: "Invalid automation request" }); return }
            if (value?.type === "hello") {
                send({ type: "hello", extension: "electron", timeout_ms: 8000 })
                if (host) return
                const child = host = spawn(process.execPath, [join(directory, "host.cjs")], { env: { ...process.env, JAZU_HOST_CWD:process.cwd(), ELECTRON_RUN_AS_NODE: "1" }, stdio: "pipe", windowsHide: true })
                const reader = new Frame_Reader()
                child.stdin.on("error", () => { if (host === child) close() })
                child.stdout.on("data", bytes => { if (host !== child) return; try { for (const reply of reader.push(bytes)) send(reply) } catch { close(); send({ type: "host_error", message: "Invalid native host frame" }) } })
                child.stderr.on("data", bytes => process.stderr.write(bytes))
                child.once("error", () => { if (host === child) host = null; send({ type: "host_error", message: "Native host could not start" }) })
                child.once("exit", () => { if (host === child) { host = null; send({ type: "host_closed" }) } })
                return
            }
            parse_request(message)
            if (host && host.stdin.writableLength < 4 * 1024 * 1024) host.stdin.write(encode_frame(message))
        } catch { send({ type: "host_error", message: "Invalid native request" }) }
    }
    ipcMain.on("jazu-host", receive)
    let checking = false
    const timer = required ? setInterval(() => {
        if (!host || checking) return
        checking = true
        const epoch = generation
        void authorize().then(allowed => { if (!allowed && epoch === generation) { close(); send({ type: "host_closed" }) } }).finally(() => { checking = false })
    }, 1000) : undefined
    window.webContents.on("did-start-navigation", (_event, _url, in_place, main) => { if (main) close(); if (navigation_detaches(in_place, main)) { agent.detach(); views.detach() } })
    window.once("closed", () => { clearInterval(timer); close(); void agent.dispose(); views.dispose(); ipcMain.removeListener("jazu-host", receive) })
}
