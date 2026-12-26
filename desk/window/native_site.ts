/*
 * An auto-site window on the Host Computer as a native browser view: the site is real Chromium inside the desktop window, not a stream.
 *
 * Entities
 *   native_site   the body of the window: a placeholder the native view is laid over, and the window head's address bar and back/forward/reload driving that view
 * Responsibilities
 *   The view stays live, focused or not, while the placeholder is on screen and uncovered, because a native view paints above the page;
 *   while it is hidden the placeholder shows the picture Electron sent. A link that wants a new window opens another desk window.
 *   Closing the window, changing its file or leaving the page closes the view.
 */
import type { desk_window } from "../index.ts"
import { new_window, state, focus_window, close_window, text } from "../index.ts"
import { open_source } from "./index.ts"
import { override_navigation, sync_navigation, type Live_Navigation } from "../action/history.ts"
import { views_client } from "../host/views.ts"
import { site_address } from "../server/windows.ts"
import { parse_browser_page } from "../../shared/browser/page_url.ts"
import { browser_context } from "./browser_context.ts"
import { browser_dialog } from "./browser_dialog.ts"
import { browser_picker } from "./browser_picker.ts"
import { compute_of } from "../host/agent.ts"
import { selected_compute, select_compute } from "../menu/computes.ts"

// A split editor attaches only once the parent's native page exists; rerenders replace its ID and reconnect the editor.
const native_views = new WeakMap<desk_window, number>()

export function native_site(item: desk_window, signal: AbortSignal, url: string, profile?: string, parent_profile?: string, inspect?: desk_window): HTMLElement {
    const views = views_client()
    const root = document.createElement("div"); root.className = "server_site server_site_native"
    if (inspect) root.classList.add("server_site_devtools")
    const place = document.createElement("div"); place.className = "server_site_feed server_site_view"
    const picture = document.createElement("img"); picture.className = "server_site_snapshot"; picture.alt = ""; picture.hidden = true
    place.append(picture)
    root.append(place)

    let id = 0, target_id = 0
    const navigation_id = () => inspect ? native_views.get(inspect) : id
    const navigation: Live_Navigation = {
        path: url, can_back: false, can_forward: false,
        open: value => { if (parse_browser_page(value)) { void open_source(item, value); return }; const address = site_address(value) ?? (/^https?:\/\//i.test(value.trim()) ? value.trim() : null), target = navigation_id(); if (address && target) views.navigate(target, address) },
        navigate: action => { const target = navigation_id(); if (target) views.command(target, action === "previous" ? "back" : action === "forward" ? "forward" : "reload") },
    }
    const restore_navigation = override_navigation(item, navigation)
    let shown = false, followed_focus = false, last = ""
    let context_open = false
    const interactions = new Map<number, AbortController>()
    const interaction = (token: number) => { const controller = new AbortController(); interactions.set(token, controller); return AbortSignal.any([signal, controller.signal]) }
    const receive: Parameters<typeof views.open>[1] = reply => {
        if (reply.type === "view_context" || reply.type === "view_dialog" || reply.type === "view_picker") {
            // Main already hid the view. Mirror that immediately, so even an immediate dismissal sends a restoring show command.
            shown = false; picture.hidden = false; views.command(id, "hide")
        }
        switch (reply.type) {
            case "view_cancel": interactions.get(reply.token)?.abort(); interactions.delete(reply.token); break
            case "view_context":
                focus_window(item); context_open = true
                browser_context(reply.context, action => { views.respond({ type: "view", op: "context", id, token: reply.token, action }); if (action === "dismiss") { context_open = false; interactions.delete(reply.token) } }, interaction(reply.token))
                break
            case "view_dialog":
                focus_window(item)
                void browser_dialog(reply.dialog, interaction(reply.token)).then(result => { interactions.delete(reply.token); views.respond({ type: "view", op: "dialog", id, token: reply.token, ...result }) })
                break
            case "view_picker": {
                const request_signal = interaction(reply.token)
                void browser_picker(reply.directory, reply.multiple, request_signal).then(paths => { interactions.delete(reply.token); views.respond({ type: "view", op: "pick", id, token: reply.token, paths }); if (!request_signal.aborted) focus_window(item) })
                break
            }
            case "view_state":
                delete place.dataset.state
                if (!inspect && reply.url && reply.url !== "about:blank") native_views.set(item, id)
                navigation.path = reply.url || navigation.path; navigation.can_back = reply.back; navigation.can_forward = reply.forward
                if (inspect) item.name = text("server_site_devtools")
                else if (reply.title) item.name = reply.title
                place.dataset.loading = reply.loading ? "true" : "false"
                sync_navigation(item)
                break
            case "view_focus": focus_window(item); break
            case "view_download": close_window(item); break
            case "view_popup": {
                const owner = compute_of(item, selected_compute)
                void (owner === selected_compute() ? Promise.resolve() : select_compute(owner)).then(() => { if (!signal.aborted) { const created = new_window(); if (created) void open_source(created, reply.url) } }).catch(console.error)
                break
            }
            case "view_snapshot": picture.src = reply.image; picture.hidden = shown; break
            case "view_error": place.dataset.state = reply.message; break
            case "view_gone":
                if (inspect) id = 0
                else if (native_views.get(item) === id) native_views.delete(item)
                place.dataset.state = text("server_site_gone"); break
        }
    }
    const connect = () => {
        if (!inspect) return
        const target = native_views.get(inspect) ?? 0
        if (target === target_id) return
        if (id) views.close(id)
        target_id = target; shown = false; followed_focus = false; last = ""
        id = target ? views.devtools(target, receive) : 0
        place.dataset.state = text("server_site_connecting")
    }
    if (!inspect) id = views.open(url, receive, profile, parent_profile)

    // Where the placeholder is, and whether the native view may cover it
    const wanted = (): boolean => {
        if (!root.isConnected || item.minimized || item.hidden) return false
        if (context_open) return false
        if (document.querySelector("dialog[open], [popover]:popover-open")) return false
        const rect = place.getBoundingClientRect()
        if (rect.width <= 8 || rect.height <= 8 || rect.bottom <= 0 || rect.right <= 0 || rect.top >= innerHeight || rect.left >= innerWidth) return false
        // A native view paints above the page, so it steps aside only for a menu, dialog or another desk window over it.
        // The window's own borders and decorative layers must not count: they would keep the view hidden for good.
        const over = Array.from(document.querySelectorAll("details.list[open] > .list_drop, [role=menu], .realtime_notification, .desk_side"))
            .some(node => { const box = node.getBoundingClientRect(); return box.width > 0 && box.height > 0 && box.left < rect.right - 4 && box.right > rect.left + 4 && box.top < rect.bottom - 4 && box.bottom > rect.top + 4 })
        if (over) return false
        return [.1, .5, .9].every(x => [.1, .5, .9].every(y => {
            const other = document.elementFromPoint(rect.left + x * rect.width, rect.top + y * rect.height)?.closest(".desk_wbox")
            return !other || other === item.el || other.contains(item.el) || item.el.contains(other)
        }))
    }
    const sync = (): void => {
        connect()
        if (!id) return
        const rect = place.getBoundingClientRect()
        const key = `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)},${Math.round(rect.height)}`
        if (key !== last) { last = key; views.bounds(id, rect.left, rect.top, rect.width, rect.height) }
        const visible = wanted()
        if (visible !== shown) { shown = visible; picture.hidden = visible; views.command(id, visible ? "show" : "hide") }
        const focused = visible && state.focused === item
        const controls = item.el.querySelector(".desk_wbox_head")?.contains(document.activeElement)
        if (focused && !followed_focus && !controls) views.command(id, "focus")
        followed_focus = focused
    }
    let frame = 0
    const loop = (): void => { sync(); frame = requestAnimationFrame(loop) }
    frame = requestAnimationFrame(loop)
    // Typing into the window's own controls moves focus to the page; clicking the placeholder (the snapshot) brings the view back
    place.addEventListener("pointerdown", () => { focus_window(item); if (id) views.command(id, "focus") }, { signal })

    signal.addEventListener("abort", () => { cancelAnimationFrame(frame); restore_navigation(); if (native_views.get(item) === id) native_views.delete(item); if (id) views.close(id) })
    return root
}
