/* Compute-owned native browser profiles, navigation and internal-page IPC.
 * The injected BROWSER bundle owns records and extensions. Web content stays sandboxed without a desktop host bridge;
 * internal-page IPC is pinned to recognized main frames and always uses the sender's own session. */
import { app, ipcMain, session, protocol } from "electron"
import { join } from "node:path"
import { rm } from "node:fs/promises"
import { browser_text } from "./browser/text.ts"
import { profile_pattern, type Browser_Dialog } from "../../shared/host/views.ts"
import { snapshot_profile, forget_snapshot } from "../../shared/host/profile_snapshot.ts"
import { init_browser_records, browser_records } from "./browser/records.ts"
import { parse_desktop_request } from "../../shared/host/desktop.ts"
import type { Browser_Request } from "../../shared/browser/data.ts"
import { parse_browser_page } from "../../shared/browser/page_url.ts"

protocol.registerSchemesAsPrivileged([{ scheme: "browser", privileges: { secure: true } }])
const internal_html = "<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; style-src 'unsafe-inline'; form-action 'none'\"><style>body{font:16px system-ui;margin:24px}button,input{font:inherit;margin:4px}li{margin:12px 0}</style><main></main>"
let browser_directory: string | undefined
const browser_contents = new WeakSet<Electron.WebContents>()
const pickers = new WeakMap<Electron.WebContents, () => Promise<string | null>>()
const prompts = new WeakMap<Electron.WebContents, (message: string) => Promise<boolean>>()
const values = new WeakMap<Electron.WebContents, (value: Browser_Dialog) => Promise<{ accept: boolean, value?: string } | null>>()
export function register_browser_interactions(contents: Electron.WebContents, picker: () => Promise<string | null>, prompt: (message: string) => Promise<boolean>, value: (value: Browser_Dialog) => Promise<{ accept: boolean, value?: string } | null>): void { pickers.set(contents, picker); prompts.set(contents, prompt); values.set(contents, value) }

export function init_browser(directory: string): void {
    if (browser_directory) return
    init_browser_records(directory)
    browser_directory = directory
    ipcMain.on("jazu-browser-dialog", (event, value: unknown) => {
        const input = value as { kind?: unknown, message?: unknown, initial?: unknown } | null
        const frame = event.senderFrame, ask = values.get(event.sender)
        if (!browser_contents.has(event.sender) || !frame || !ask || !input || !["alert", "confirm", "prompt"].includes(String(input.kind)) || typeof input.message !== "string" || input.message.length > 16384 || typeof input.initial !== "string" || input.initial.length > 16384) { event.returnValue = null; return }
        const reply = (result: unknown) => { if (!event.sender.isDestroyed() && !frame.detached) event.returnValue = result }
        void ask({ kind: input.kind as "alert" | "confirm" | "prompt", message: input.message, initial: input.initial, origin: frame.url }).then(result => { reply(input.kind === "prompt" ? result?.accept ? result.value ?? "" : null : Boolean(result?.accept)) }, error => { console.error("Browser dialog failed", error); reply(null) })
    })
    ipcMain.handle("jazu-browser-page", async (event, value: unknown) => {
        if (!browser_contents.has(event.sender) || event.senderFrame !== event.sender.mainFrame || !parse_browser_page(event.senderFrame.url)) throw new Error("Browser page access denied")
        const request = parse_desktop_request(value)
        if (request.op !== "browser_read" && request.op !== "browser_change" && request.op !== "browser_install") throw new Error("Invalid browser page operation")
        // An internal page always operates on its own session; renderer-supplied profile selectors have no authority here.
        if (request.op === "browser_install") {
            const folder = await pickers.get(event.sender)?.()
            if (folder) await browser_records().install(event.sender.session, folder)
            return {}
        }
        return browser_request(request, event.sender.session)
    })
}

export function observe_browser(contents: Electron.WebContents): Promise<void> {
    browser_contents.add(contents)
    return browser_records().observe(contents)
}

export async function browser_request(request: Browser_Request, current?: Electron.Session): Promise<unknown> {
    if (!current && request.profile && request.parent_profile) await inherit_browser_profile(request.profile, request.parent_profile)
    const profile = current ?? browser_profile(request.profile)
    const records = browser_records()
    if (request.op === "browser_read") return records.read(profile, request.page, request.query)
    if (request.op === "browser_change") { await records.change(profile, request.change); return {} }
    if (!request.folder) throw new Error("Select an extension folder in the desktop")
    await records.install(profile, request.folder)
    return {}
}

export function browser_preload(): string {
    if (!browser_directory) throw new Error("The browser runtime has not been initialized")
    return join(browser_directory, "browser-page.cjs")
}

const configured = new WeakSet<Electron.Session>()

// The persistent profile of a browser surface, with its permission prompts. Without a name it is the desktop's browser profile
// (Ctrl+N windows and the Host Computer); a name is one computer's own profile, sharing nothing with any other.
export function browser_profile(name?: string): Electron.Session {
    if (name !== undefined && !profile_pattern.test(name)) throw new Error("Invalid browser profile")
    const labels = browser_text(app.getLocale()), profile = session.fromPartition(name ? `persist:computer-${name}` : "persist:workspace-browser")
    if (!configured.has(profile)) {
        configured.add(profile)
        profile.protocol.handle("browser", request => parse_browser_page(request.url) ? new Response(internal_html, { headers: { "content-type": "text/html; charset=utf-8" } }) : new Response("Unknown browser page", { status: 404 }))
        profile.setPermissionRequestHandler((contents, permission, callback, details) => {
            if (!["media", "notifications", "clipboard-sanitized-write"].includes(permission)) {callback(false);return}
            let origin: string
            try { origin = new URL(details.requestingUrl || contents.getURL()).origin } catch {callback(false);return}
            const label = permission === "media" ? labels.media : permission === "notifications" ? labels.notifications : labels.clipboard
            void (prompts.get(contents)?.(labels.permission(origin,label)) ?? Promise.resolve(false)).then(allowed=>callback(!contents.isDestroyed()&&allowed),()=>callback(false))
        })
    }
    return profile
}

/** Snapshot before the child's session is opened; its files and subsequent logins remain independent. */
const forks = new Map<string, Promise<void>>()
export function inherit_browser_profile(name: string, parent: string): Promise<void> {
    if (!profile_pattern.test(name) || !profile_pattern.test(parent) || name === parent) return Promise.reject(new Error("Invalid browser profile"))
    const previous = forks.get(name)
    if (previous) return previous
    const job = (async () => {
        await forks.get(parent)
        await snapshot_profile(browser_profile(parent === "host-computer" ? undefined : parent), join(app.getPath("userData"), "Partitions", `computer-${name}`), () => browser_profile(name))
    })()
    forks.set(name, job); job.catch(() => forks.delete(name))
    return job
}

// Everything a profile stored: cookies, logins, local storage, databases, caches
export async function forget_browser_profile(name: string): Promise<void> {
    if (!profile_pattern.test(name)) throw new Error("Invalid browser profile")
    await forks.get(name)?.catch(() => {})
    const profile = session.fromPartition(`persist:computer-${name}`)
    if (browser_directory) await browser_records().clear(profile)
    await profile.clearStorageData()
    await profile.clearCache()
    await profile.clearAuthCache()
    const target = join(app.getPath("userData"), "Partitions", `computer-${name}`)
    forget_snapshot(target)
    forks.delete(name)
    await rm(target + ".parent", { force: true })
}
