/*
 * The Host Computer's embedded browser views in Electron's main process (see shared/host/views.ts for the messages).
 *
 * Entities
 *   host_views   one per desktop window; owns the WebContentsViews that auto-site windows on the host show
 * Responsibilities
 *   Each view is plain Chromium on the persistent browser profile: no proxy, no frame streaming, no desktop bridge, sandboxed.
 *   Only http(s) addresses load; links that open a new window are handed to the page, which opens another desk window.
 *   A page load, a closed window or a closed desk window removes every view, so none outlives the page that placed it.
 * Limits
 *   At most max_views at a time; rectangles are clamped to the window and scaled by its zoom factor.
 */
import { WebContentsView, type BrowserWindow } from "electron"
import { browser_address } from "../browser/address.ts"
import { browser_profile, forget_browser_profile, inherit_browser_profile, browser_preload, observe_browser } from "../browser.ts"
import { max_profiles, max_views, parse_view_request, type View_Reply, type View_Request } from "../../../shared/host/views.ts"

const hide_wait_ms = 250
type Entry = { view: WebContentsView, visible: boolean, profile?: string }
export type Host_Views = { receive(message: unknown): boolean, detach(): void, dispose(): void }

export function host_views(window: BrowserWindow): Host_Views {
    const views = new Map<number, Entry>()
    const profiles = new Set<string>()
    const pending = new Map<number, View_Request[]>()
    const opening_profiles = new Map<number, string>()
    const send = (reply: View_Reply) => { if (!window.isDestroyed()) window.webContents.send("jazu-host", reply) }
    const alive = (entry: Entry | undefined): entry is Entry => !!entry && !entry.view.webContents.isDestroyed()

    function publish(id: number, entry: Entry): void {
        if (!alive(entry)) return
        const contents = entry.view.webContents
        send({ type: "view_state", id, url: contents.getURL(), title: contents.getTitle(), loading: contents.isLoading(), back: contents.navigationHistory.canGoBack(), forward: contents.navigationHistory.canGoForward() })
    }
    function close(id: number): void {
        const entry = views.get(id)
        if (!entry) return
        views.delete(id)
        try { window.contentView.removeChildView(entry.view) } catch { /* the window is already closing */ }
        if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close({ waitForBeforeUnload: false })
    }
    function open(id: number, url: string, profile?: string): void {
        if (views.has(id)) return
        if (views.size >= max_views) { send({ type: "view_error", id, message: "Too many browser views" }); return }
        if (profile && !profiles.has(profile)) {
            if (profiles.size >= max_profiles) { send({ type: "view_error", id, message: "Too many browser profiles" }); return }
            profiles.add(profile)
        }
        let address: string
        try { address = browser_address(url, true) } catch (error) { send({ type: "view_error", id, message: error instanceof Error ? error.message : String(error) }); return }
        const view = new WebContentsView({ webPreferences: { session: browser_profile(profile), preload: browser_preload(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
        const ready = observe_browser(view.webContents).catch(error => send({ type: "view_error", id, message: String(error) }))
        const entry: Entry = { view, visible: false, profile }
        views.set(id, entry)
        view.setVisible(false)
        view.setBounds({ x: 0, y: 0, width: 1, height: 1 })
        window.contentView.addChildView(view)
        const contents = view.webContents
        for (const event of ["did-navigate", "did-navigate-in-page", "did-start-loading", "did-stop-loading", "page-title-updated"] as const) contents.on(event as "did-navigate", () => publish(id, entry))
        const guard = (event: Electron.Event, next: string) => { try { browser_address(next) } catch { event.preventDefault() } }
        contents.on("will-navigate", guard); contents.on("will-redirect", guard)
        contents.setWindowOpenHandler(({ url: target }) => { try { send({ type: "view_popup", id, url: browser_address(target) }) } catch { /* not a web address */ } return { action: "deny" } })
        contents.on("focus", () => send({ type: "view_focus", id }))
        contents.on("render-process-gone", () => send({ type: "view_error", id, message: "The page crashed" }))
        void ready.then(() => { if (!contents.isDestroyed()) return contents.loadURL(address) }).catch(() => publish(id, entry))
    }
    function bounds(id: number, entry: Entry, x: number, y: number, width: number, height: number): void {
        const zoom = window.webContents.getZoomFactor(), area = window.getContentBounds()
        const left = Math.min(Math.max(0, Math.round(x * zoom)), area.width), top = Math.min(Math.max(0, Math.round(y * zoom)), area.height)
        entry.view.setBounds({ x: left, y: top, width: Math.max(1, Math.min(Math.round(width * zoom), area.width - left)), height: Math.max(1, Math.min(Math.round(height * zoom), area.height - top)) })
    }
    function hide(id: number, entry: Entry): void {
        if (!entry.visible) return
        entry.visible = false
        // The page keeps a picture of what was on screen while the view is out of the way. A capture can stall, so the view never waits longer than a moment for it
        const picture = entry.view.webContents.capturePage().then(image => { if (!image.isEmpty()) send({ type: "view_snapshot", id, image: `data:image/jpeg;base64,${image.toJPEG(70).toString("base64")}` }) }, () => {})
        const patience = new Promise<void>(done => { setTimeout(done, hide_wait_ms) })
        void Promise.race([picture, patience]).finally(() => { if (!entry.visible && alive(entry)) entry.view.setVisible(false) })
    }

    const controller: Host_Views = {
        receive(message) {
            const request = parse_view_request(message)
            if (!request) return false
            if (request.op === "fork") {
                if (!profiles.has(request.profile) && profiles.size >= max_profiles) return true
                profiles.add(request.profile)
                void inherit_browser_profile(request.profile, request.parent_profile).catch(error => console.warn("Could not inherit browser profile", error))
                return true
            }
            if (request.op === "open") {
                if (request.profile && request.parent_profile) {
                    if (pending.has(request.id) || views.has(request.id)) return true
                    if (pending.size + views.size >= max_views) { send({ type: "view_error", id: request.id, message: "Too many browser views" }); return true }
                    pending.set(request.id, [])
                    opening_profiles.set(request.id, request.profile)
                    void inherit_browser_profile(request.profile, request.parent_profile).then(() => {
                        const queued = pending.get(request.id)
                        pending.delete(request.id)
                        opening_profiles.delete(request.id)
                        if (queued && !window.isDestroyed()) {
                            open(request.id, request.url, request.profile)
                            for (const message of queued) controller.receive(message)
                        }
                    }, error => { opening_profiles.delete(request.id); if (pending.delete(request.id)) send({ type: "view_error", id: request.id, message: String(error) }) })
                } else open(request.id, request.url, request.profile)
                return true
            }
            if (request.op === "forget") {
                for (const [id, profile] of opening_profiles) if (profile === request.profile) { pending.delete(id); opening_profiles.delete(id) }
                // Views that still show the profile go first, then its data
                for (const [id, entry] of [...views]) if (entry.profile === request.profile) { close(id); send({ type: "view_gone", id }) }
                profiles.delete(request.profile)
                void forget_browser_profile(request.profile).catch(() => {})
                return true
            }
            if (pending.has(request.id)) {
                if (request.op === "close") { pending.delete(request.id); opening_profiles.delete(request.id) }
                else { const queue = pending.get(request.id)!; if (queue.length < 128) queue.push(request) }
                return true
            }
            const entry = views.get(request.id)
            if (!alive(entry)) { if (request.op !== "close") send({ type: "view_gone", id: request.id }); return true }
            const contents = entry.view.webContents
            switch (request.op) {
                case "bounds": bounds(request.id, entry, request.x, request.y, request.width, request.height); break
                case "show": entry.visible = true; entry.view.setVisible(true); break
                case "hide": hide(request.id, entry); break
                case "navigate": try { void contents.loadURL(browser_address(request.url)).catch(() => publish(request.id, entry)) } catch (error) { send({ type: "view_error", id: request.id, message: error instanceof Error ? error.message : String(error) }) } break
                case "back": if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack(); break
                case "forward": if (contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward(); break
                case "reload": contents.reload(); break
                case "stop": contents.stop(); break
                case "focus": contents.focus(); break
                case "close": close(request.id); break
            }
            return true
        },
        detach() { pending.clear(); opening_profiles.clear(); for (const id of [...views.keys()]) close(id) },
        dispose() { pending.clear(); opening_profiles.clear(); for (const id of [...views.keys()]) close(id) },
    }
    return controller
}
