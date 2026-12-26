/* Compute-owned native browser profiles, navigation and internal-page IPC.
 * The injected BROWSER bundle owns records and extensions. Web content stays sandboxed without a desktop host bridge;
 * internal-page IPC is pinned to recognized main frames and always uses the sender's own session. */
import { app, BrowserWindow, WebContentsView, ipcMain, session, dialog, protocol } from "electron"
import { join } from "node:path"
import { rm } from "node:fs/promises"
import { browser_address } from "./browser/address.ts"
import { browser_text } from "./browser/text.ts"
import { profile_pattern } from "../../shared/host/views.ts"
import { snapshot_profile, forget_snapshot } from "../../shared/host/profile_snapshot.ts"
import { init_browser_records, browser_records } from "./browser/records.ts"
import { parse_desktop_request } from "../../shared/host/desktop.ts"
import type { Browser_Request } from "../../shared/browser/data.ts"
import { parse_browser_page } from "../../shared/browser/page_url.ts"

protocol.registerSchemesAsPrivileged([{ scheme: "browser", privileges: { secure: true } }])
const internal_html = "<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; style-src 'unsafe-inline'; form-action 'none'\"><style>body{font:16px system-ui;margin:24px}button,input{font:inherit;margin:4px}li{margin:12px 0}</style><main></main>"
let browser_directory: string | undefined
const browser_contents = new WeakSet<Electron.WebContents>()

export function init_browser(directory: string): void {
    if (browser_directory) return
    init_browser_records(directory)
    browser_directory = directory
    ipcMain.handle("jazu-browser-page", async (event, value: unknown) => {
        if (!browser_contents.has(event.sender) || event.senderFrame !== event.sender.mainFrame || !parse_browser_page(event.senderFrame.url)) throw new Error("Browser page access denied")
        const request = parse_desktop_request(value)
        if (request.op !== "browser_read" && request.op !== "browser_change" && request.op !== "browser_install") throw new Error("Invalid browser page operation")
        // An internal page always operates on its own session; renderer-supplied profile selectors have no authority here.
        return browser_request(request, BrowserWindow.fromWebContents(event.sender) ?? undefined, event.sender.session)
    })
}

export function observe_browser(contents: Electron.WebContents): Promise<void> {
    browser_contents.add(contents)
    return browser_records().observe(contents)
}

export async function browser_request(request: Browser_Request, owner?: BrowserWindow, current?: Electron.Session): Promise<unknown> {
    if (!current && request.profile && request.parent_profile) await inherit_browser_profile(request.profile, request.parent_profile)
    const profile = current ?? browser_profile(request.profile)
    const records = browser_records()
    if (request.op === "browser_read") return records.read(profile, request.page, request.query)
    if (request.op === "browser_change") { await records.change(profile, request.change); return {} }
    const options: Electron.OpenDialogOptions = { properties: ["openDirectory"] }
    const picked = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options))
    if (!picked.canceled && picked.filePaths[0]) await records.install(profile, picked.filePaths[0])
    return {}
}

export function browser_preload(): string {
    if (!browser_directory) throw new Error("The browser runtime has not been initialized")
    return join(browser_directory, "browser-page.cjs")
}

const toolbar_html = (labels: ReturnType<typeof browser_text>) => `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'"><title>${labels.title}</title><style>
*{box-sizing:border-box}body{margin:0;background:#202329;color:#f4f5f7;font:14px system-ui}form{display:flex;gap:6px;padding:6px;height:44px}button,input{font:inherit;border:1px solid #606773;border-radius:5px;background:#30353e;color:inherit;padding:4px 10px}button:disabled{opacity:.4}input{flex:1;min-width:0}#status{height:22px;padding:0 10px;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style><form><button type="button" data-action="back" aria-label="${labels.back}">←</button><button type="button" data-action="forward" aria-label="${labels.forward}">→</button><button type="button" data-action="reload" aria-label="${labels.reload}">↻</button><input id="address" aria-label="${labels.address}" placeholder="${labels.placeholder}" autocomplete="off"><button type="submit">${labels.go}</button></form><div id="status" role="status"></div>`
const height = 66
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
            void dialog.showMessageBox({type:"question",buttons:[labels.deny,labels.allow],defaultId:0,cancelId:0,message:labels.permission(origin,label)}).then(result=>callback(!contents.isDestroyed()&&result.response===1),()=>callback(false))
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

export function open_browser(value: string, directory: string): BrowserWindow {
    init_browser(directory)
    const labels=browser_text(app.getLocale()), toolbar=`data:text/html;charset=utf-8,${encodeURIComponent(toolbar_html(labels))}`
    const address = browser_address(value, true), profile = browser_profile()
    const window = new BrowserWindow({width:1280,height:900,title:labels.title,autoHideMenuBar:true,webPreferences:{preload:join(directory,"browser.cjs"),sandbox:true,contextIsolation:true,nodeIntegration:false}})
    const view = new WebContentsView({webPreferences:{session:profile,preload:browser_preload(),sandbox:true,contextIsolation:true,nodeIntegration:false}})
    const ready = observe_browser(view.webContents).catch(error => console.error("Could not restore browser extensions", error))
    window.contentView.addChildView(view)
    const resize = () => {const bounds=window.getContentBounds();view.setBounds({x:0,y:height,width:Math.max(1,bounds.width),height:Math.max(1,bounds.height-height)})}
    window.on("resize",resize);resize()
    const publish = (message?: string) => {
        if(window.isDestroyed()||view.webContents.isDestroyed())return
        const title=view.webContents.getTitle() || labels.title
        window.setTitle(`${title} — ${labels.title}`)
        window.webContents.send("jazu-browser-state",{url:view.webContents.getURL()||address,title,back:view.webContents.navigationHistory.canGoBack(),forward:view.webContents.navigationHistory.canGoForward(),...(message?{message}:{})})
    }
    const navigate = (url: string) => {try{void view.webContents.loadURL(browser_address(url,true)).catch(()=>publish(labels.failed))}catch(error){publish(labels.invalid)}}
    const receive = (event: Electron.IpcMainEvent, input: unknown) => {
        if(event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||event.senderFrame.url!==toolbar||!input||typeof input!=="object")return
        const request=input as {action?:string,url?:string}
        if(request.action==="navigate"&&typeof request.url==="string")navigate(request.url)
        else if(request.action==="back"&&view.webContents.navigationHistory.canGoBack())view.webContents.navigationHistory.goBack()
        else if(request.action==="forward"&&view.webContents.navigationHistory.canGoForward())view.webContents.navigationHistory.goForward()
        else if(request.action==="reload")view.webContents.reload()
        else if(request.action==="state")publish()
    }
    ipcMain.on("jazu-browser-command",receive)
    window.webContents.setWindowOpenHandler(()=>({action:"deny"}))
    window.webContents.on("will-navigate",event=>event.preventDefault())
    const shortcut=(event:Electron.Event,input:Electron.Input)=>{
        if(input.type!=="keyDown"||!(input.control||input.meta))return
        if(input.key.toLowerCase()==="n"){event.preventDefault();open_browser("about:blank",directory)}
        if(input.key.toLowerCase()==="l"){event.preventDefault();window.webContents.focus();window.webContents.send("jazu-browser-focus")}
    }
    window.webContents.on("before-input-event",shortcut);view.webContents.on("before-input-event",shortcut)
    view.webContents.on("did-navigate",()=>publish());view.webContents.on("did-navigate-in-page",()=>publish());view.webContents.on("did-stop-loading",()=>publish());view.webContents.on("page-title-updated",()=>publish())
    const guard=(event:Electron.Event,url:string)=>{try{browser_address(url,true)}catch{event.preventDefault();publish(labels.invalid)}}
    view.webContents.on("will-navigate",guard);view.webContents.on("will-redirect",guard)
    view.webContents.setWindowOpenHandler(({url})=>{try{open_browser(url,directory)}catch{}return {action:"deny"}})
    window.once("closed",()=>{ipcMain.removeListener("jazu-browser-command",receive);if(!view.webContents.isDestroyed())view.webContents.close({waitForBeforeUnload:false})})
    void window.loadURL(toolbar).then(()=>ready).then(()=>{if(!window.isDestroyed())navigate(address)}).catch(error=>console.error("Could not open browser window", error))
    return window
}
