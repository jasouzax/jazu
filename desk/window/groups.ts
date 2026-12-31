// Tab groups: a theme that opts in (--desk-tab-groups: 1 on :root, as the VSCodium theme does) shows each window as a tab, and windows that share
// a group share one cell of the desk, like the editor groups of a code editor. Only the active tab of a group is on the desk; the others are
// `stacked` (index.ts leaves them out of the layout). Every other theme never sees any of this: the tab strips are created here when the theme
// asks for them and removed when it stops asking, and the group state is cleared then, so each window is back in a cell of its own.
import { state, arrange, schedule_layout, group_hooks, swap_cell, compact_desk, close_window, new_window, focus_window, dock_window, label_of, window_of, type desk_window } from "../index.ts"

let enabled = false
let dragging = false
let policy_dirty = true

const key_of = (item: desk_window): number => item.group ?? item.id
const rank_of = (item: desk_window): number => item.rank ?? item.id
const is_live = (item: desk_window): boolean => !item.el.hasAttribute("data-overview-window") && !item.hidden && !item.minimized && !item.stacked

function members(key: number): desk_window[] {
    return state.windows.filter(item => !item.el.hasAttribute("data-overview-window") && !item.hidden && key_of(item) === key).sort((a, b) => rank_of(a) - rank_of(b))
}
function wanted(): boolean {
    return Boolean(state.desk) && getComputedStyle(document.documentElement).getPropertyValue("--desk-tab-groups").trim() === "1"
}
function active_of(key: number): desk_window | undefined { return members(key).find(item => !item.stacked) }

/** Makes `item` the shown tab of its group (it takes the cell of the one that was shown). */
function select(item: desk_window): void {
    if (!item.stacked) return
    const current = active_of(key_of(item))
    if (current && current !== item) { swap_cell(current, item); current.stacked = true }
    item.stacked = false
}

/** Takes `item` out of the cell it holds (another tab of its group takes the cell, or the cell goes), leaving it stacked and cell-less. */
function detach(item: desk_window): void {
    if (item.stacked) return
    const others = members(key_of(item)).filter(entry => entry !== item)
    const next = others.find(entry => rank_of(entry) > rank_of(item)) ?? others[others.length - 1]
    swap_cell(item, next ?? null)
    if (next) next.stacked = false
    if (state.focused === item && next) state.focused = next
    item.stacked = true
}

/** Moves `item` into the group `key` as its shown tab, before `before` (or last). */
function join(item: desk_window, key: number, before?: desk_window | null): void {
    const target = active_of(key)
    if (!target) return
    if (key_of(item) !== key) {
        detach(item)
        item.group = key
        item.stacked = true
        swap_cell(target, item)
        target.stacked = true
        item.stacked = false
    } else select(item)
    const list = members(key).filter(entry => entry !== item)
    const at = before && list.includes(before) ? list.indexOf(before) : list.length
    const low = at > 0 ? rank_of(list[at - 1]) : rank_of(list[0] ?? item) - 1
    const high = at < list.length ? rank_of(list[at]) : rank_of(list[list.length - 1] ?? item) + 1
    item.rank = (low + high) / 2
    state.focused = null
    focus_window(item)
}

/** Gives `item` a cell of its own again (as a split does) so it can be docked beside another window. */
function leave(item: desk_window): void {
    if (key_of(item) === item.id && members(item.id).length === 1) return
    detach(item)
    item.group = undefined
    item.stacked = false
    item.rank = undefined
}

function reconcile(): void {
    const keys = new Set(state.windows.filter(item => !item.el.hasAttribute("data-overview-window") && !item.hidden).map(key_of))
    for (const key of keys) {
        const list = members(key)
        if (list.length === 0) continue
        const active = list.filter(item => !item.stacked)
        const prefer = list.find(item => item === state.focused) ?? active[0] ?? list[0]
        if (active.length === 0) prefer.stacked = false
        for (const other of active) if (other !== prefer && list.length > 1) { swap_cell(other, null); other.stacked = true }
    }
}

function clear(): void {
    for (const item of state.windows) { item.stacked = false; item.group = undefined; item.rank = undefined }
    for (const strip of document.querySelectorAll(".desk_wbox_tabs")) strip.remove()
    state.desk?.removeAttribute("data-tab-groups")
}

// ---- the tab strips -----------------------------------------------------------------------------------------------------------------

function svg(path: string): SVGSVGElement {
    const root = document.createElementNS("http://www.w3.org/2000/svg", "svg"), line = document.createElementNS("http://www.w3.org/2000/svg", "path")
    root.setAttribute("viewBox", "0 0 16 16")
    root.setAttribute("width", "16")
    root.setAttribute("height", "16")
    root.setAttribute("aria-hidden", "true")
    root.setAttribute("focusable", "false")
    line.setAttribute("d", path)
    line.setAttribute("fill", "none")
    line.setAttribute("stroke", "currentColor")
    line.setAttribute("stroke-width", "1.4")
    line.setAttribute("stroke-linecap", "round")
    root.append(line)
    return root
}
const close_path = "M4 4l8 8M12 4l-8 8", plus_path = "M8 3.5v9M3.5 8h9"

function strip_of(item: desk_window): HTMLElement | null {
    const head = item.el.querySelector<HTMLElement>(":scope > .desk_wbox_head")
    if (!head) return null
    let strip = head.querySelector<HTMLElement>(":scope > .desk_wbox_tabs")
    if (!strip) {
        strip = document.createElement("nav")
        strip.className = "desk_wbox_tabs"
        strip.setAttribute("role", "tablist")
        head.prepend(strip)
    }
    return strip
}

function render(): void {
    if (!enabled || !state.desk || dragging) return
    state.desk.setAttribute("data-tab-groups", "")
    const compact = compact_desk()
    for (const item of state.windows) {
        if (item.el.hasAttribute("data-overview-window")) continue
        const strip = strip_of(item)
        if (!strip) continue
        // on a narrow desk one window is in view at a time, so its strip lists every window, as the taskbar does elsewhere
        const tabs = compact ? state.windows.filter(entry => !entry.hidden) : members(key_of(item))
        const shown = compact ? state.focused ?? item : item
        strip.setAttribute("aria-label", compact ? "Windows" : "Tabs")
        const signature = tabs.map(tab => [tab.id, label_of(tab), tab.icon, tab === shown ? 1 : 0, tab.dirty ? 1 : 0].join(":")).join("|")
        if (strip.dataset.signature === signature) continue
        strip.dataset.signature = signature
        strip.replaceChildren(...tabs.map(tab => {
            const element = document.createElement("div")
            element.className = "desk_wbox_tab"
            element.setAttribute("role", "tab")
            element.setAttribute("aria-selected", String(tab === shown))
            element.tabIndex = tab === shown ? 0 : -1
            element.dataset.tab = String(tab.id)
            element.title = label_of(tab)
            const name_of = label_of(tab)
            if (name_of.includes(".")) element.dataset.ext = name_of.slice(name_of.lastIndexOf(".") + 1).toLowerCase()
            if (tab.dirty) element.dataset.dirty = ""
            if (tab.icon) {
                const icon = document.createElement("span")
                icon.className = "desk_wbox_tab_icon"
                icon.setAttribute("aria-hidden", "true")
                icon.textContent = tab.icon
                element.append(icon)
            }
            const name = document.createElement("span")
            name.className = "desk_wbox_tab_name"
            name.textContent = label_of(tab)
            const close = document.createElement("button")
            close.type = "button"
            close.className = "desk_wbox_tab_close"
            close.tabIndex = -1
            close.setAttribute("aria-label", `Close ${label_of(tab)}`)
            close.append(svg(close_path))
            element.append(name, close)
            return element
        }))
        const add = document.createElement("button")
        add.type = "button"
        add.className = "desk_wbox_tab_new"
        add.setAttribute("aria-label", "New tab")
        add.title = "New tab"
        add.append(svg(plus_path))
        strip.append(add)
    }
}

function by_id(id: string | undefined): desk_window | null {
    return state.windows.find(item => item.id === Number(id)) ?? null
}

function choose(item: desk_window): void {
    select(item)
    state.focused = null
    focus_window(item)
    item.el.focus({ preventScroll: true })
}

function add_tab(from: desk_window): void {
    const key = key_of(from)
    const added = new_window()
    if (!added) return
    if (!compact_desk() && key_of(added) !== key) join(added, key)
}

// ---- dragging a tab: onto a strip it moves into that group; onto the middle of a window the same; onto an edge it docks beside that window -----

type drop = { kind: "tabs", target: desk_window, before: desk_window | null } | { kind: "merge", target: desk_window } | { kind: "dock", target: desk_window, side: "left" | "right" | "top" | "bottom" }

function zone(box: HTMLElement, x: number, y: number): "merge" | "left" | "right" | "top" | "bottom" {
    const rect = box.getBoundingClientRect()
    const fx = (x - rect.left) / Math.max(1, rect.width), fy = (y - rect.top) / Math.max(1, rect.height)
    const dx = Math.min(fx, 1 - fx), dy = Math.min(fy, 1 - fy)
    if (dx >= .25 && dy >= .25) return "merge"
    if (dy <= dx) return fy < .5 ? "top" : "bottom"
    return fx < .5 ? "left" : "right"
}

function start_drag(event: PointerEvent): void {
    if (!enabled || event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return
    const element = (event.target as Element).closest<HTMLElement>(".desk_wbox_tab")
    if ((event.target as Element).closest(".desk_wbox_tab_close") || !element) return
    const item = by_id(element.dataset.tab)
    if (!item || state.desk?.hasAttribute("data-fixed")) return
    const compact = compact_desk()
    const from_x = event.clientX, from_y = event.clientY
    const preview = document.createElement("div")
    preview.className = "desk_dock_preview desk_tab_preview"
    preview.setAttribute("aria-hidden", "true")
    let over: drop | null = null
    const show = (next: drop | null, rect?: DOMRect | null): void => {
        over = next
        preview.hidden = !next || !rect
        if (!next || !rect) return
        let { left, top, width, height } = rect
        if (next.kind === "dock") {
            if (next.side === "left" || next.side === "right") width /= 2
            if (next.side === "top" || next.side === "bottom") height /= 2
            if (next.side === "right") left += width
            if (next.side === "bottom") top += height
        }
        preview.dataset.drop = next.kind === "dock" ? next.side : next.kind
        Object.assign(preview.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
    }
    const move = (at: PointerEvent): void => {
        if (at.pointerId !== event.pointerId) return
        if (!dragging && Math.hypot(at.clientX - from_x, at.clientY - from_y) < 5) return
        if (!dragging) { dragging = true; document.documentElement.classList.add("desk_dragging"); document.body.append(preview) }
        const under = document.elementsFromPoint(at.clientX, at.clientY)
        const strip = under.map(found => found.closest<HTMLElement>(".desk_wbox_tabs")).find(Boolean) ?? null
        if (strip) {
            const owner = window_of(strip)
            if (!owner) return show(null)
            const tab = under.map(found => found.closest<HTMLElement>(".desk_wbox_tab")).find(Boolean) ?? null
            const hit = by_id(tab?.dataset.tab)
            const rect = tab?.getBoundingClientRect()
            const before = hit && rect ? at.clientX < rect.left + rect.width / 2 ? hit : members(key_of(hit)).filter(entry => entry !== item).find(entry => rank_of(entry) > rank_of(hit)) ?? null : null
            const mark = rect && hit ? new DOMRect(at.clientX < rect.left + rect.width / 2 ? rect.left - 1 : rect.right - 1, rect.top, 2, rect.height) : strip.getBoundingClientRect()
            return show({ kind: "tabs", target: hit ?? owner, before }, mark)
        }
        if (compact) return show(null)
        const target = under.map(found => window_of(found)).find(Boolean) ?? null
        if (!target) return show(null)
        const area = zone(target.el, at.clientX, at.clientY)
        if (area === "merge") return show(key_of(target) === key_of(item) ? null : { kind: "merge", target }, target.el.getBoundingClientRect())
        show({ kind: "dock", target, side: area }, target.el.getBoundingClientRect())
    }
    const end = (stop: Event): void => {
        if (stop instanceof PointerEvent && stop.pointerId !== event.pointerId) return
        removeEventListener("pointermove", move)
        removeEventListener("pointerup", end)
        removeEventListener("pointercancel", end)
        removeEventListener("keydown", key)
        preview.remove()
        const result = over
        if (!dragging) return
        dragging = false
        document.documentElement.classList.remove("desk_dragging")
        if (stop.type === "pointerup") {
            const swallow = (click: MouseEvent) => { click.preventDefault(); click.stopImmediatePropagation() }
            addEventListener("click", swallow, { capture: true, once: true })
            setTimeout(() => removeEventListener("click", swallow, true), 0)
        }
        if (!result || stop.type === "pointercancel") { render(); return }
        if (result.kind === "tabs") {
            if (compact) { const list = state.windows.filter(entry => !entry.hidden && entry !== item); const index = result.before ? list.indexOf(result.before) : list.length; item.rank = (index > 0 ? rank_of(list[index - 1]) : rank_of(list[0] ?? item) - 1) / 2 + (index < list.length ? rank_of(list[index]) : rank_of(list[list.length - 1] ?? item) + 1) / 2; render() }
            else join(item, key_of(result.target), result.before)
        } else if (result.kind === "merge") join(item, key_of(result.target))
        else { leave(item); dock_window(item, result.target, result.side) }
    }
    const key = (press: KeyboardEvent): void => { if (press.key === "Escape") end(new Event("pointercancel")) }
    addEventListener("pointermove", move)
    addEventListener("pointerup", end)
    addEventListener("pointercancel", end)
    addEventListener("keydown", key)
}

// ---- wiring -------------------------------------------------------------------------------------------------------------------------

function on_click(event: MouseEvent): void {
    if (!enabled) return
    const target = event.target as Element
    const tab = target.closest<HTMLElement>(".desk_wbox_tab")
    if (tab) {
        const item = by_id(tab.dataset.tab)
        if (!item) return
        event.preventDefault()
        if (target.closest(".desk_wbox_tab_close")) close_window(item)
        else choose(item)
        return
    }
    const add = target.closest<HTMLElement>(".desk_wbox_tab_new")
    if (add) {
        event.preventDefault()
        const owner = window_of(add)
        if (owner) add_tab(owner)
    }
}

function on_aux(event: MouseEvent): void {
    if (!enabled || event.button !== 1) return
    const tab = (event.target as Element).closest<HTMLElement>(".desk_wbox_tab")
    const item = tab ? by_id(tab.dataset.tab) : null
    if (item) { event.preventDefault(); close_window(item) }
}

function on_key(event: KeyboardEvent): void {
    if (!enabled) return
    const tab = (event.target as Element).closest<HTMLElement>(".desk_wbox_tab")
    if (!tab) return
    const item = by_id(tab.dataset.tab)
    if (!item) return
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(item) }
    else if (event.key === "Delete") { event.preventDefault(); close_window(item) }
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const siblings = [...tab.parentElement!.querySelectorAll<HTMLElement>(".desk_wbox_tab")]
        const next = siblings[(siblings.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1) + siblings.length) % siblings.length]
        if (next) { event.preventDefault(); next.focus() }
    }
}

let bound = false
/** Called once from bind_desk. Idle until a theme turns --desk-tab-groups on. */
export function init_groups(): void {
    if (bound) return
    bound = true
    group_hooks.arrange = () => {
        if (!state.desk) return
        if (policy_dirty) {
            policy_dirty = false
            const on = wanted()
            if (on !== enabled) { enabled = on; if (!on) clear() }
        }
        if (!enabled) return
        for (const item of state.windows) if (!item.el.hasAttribute("data-overview-window") && item.minimized) item.minimized = false
        reconcile()
        const focused = state.focused
        if (focused?.stacked && !focused.hidden) select(focused)
    }
    group_hooks.closing = item => {
        if (!enabled || item.stacked || item.el.hasAttribute("data-overview-window")) return
        const others = members(key_of(item)).filter(entry => entry !== item)
        const next = others.find(entry => rank_of(entry) > rank_of(item)) ?? others[others.length - 1]
        if (next) { swap_cell(item, next); next.stacked = false; if (state.focused === item) state.focused = next }
        else if (state.focused === item) state.focused = state.windows.filter(entry => entry !== item && is_live(entry)).pop() ?? null
    }
    document.addEventListener("jazu:desk:change", render)
    document.addEventListener("click", on_click, true)
    document.addEventListener("auxclick", on_aux)
    document.addEventListener("keydown", on_key)
    document.addEventListener("pointerdown", start_drag)
    // Only theme CSS controls grouping. Share the layout owner's frame with resize and reveal notifications.
    const invalidate_policy = () => { policy_dirty = true; schedule_layout() }
    document.addEventListener("load", event => { if ((event.target as Element)?.matches?.("link[data-theme-css]")) invalidate_policy() }, true)
    document.addEventListener("jazu:background-ready", invalidate_policy)
    addEventListener("resize", invalidate_policy)
    new MutationObserver(invalidate_policy).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-mode"] })
}
