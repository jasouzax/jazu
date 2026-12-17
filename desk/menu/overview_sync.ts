/** Menu and map stay in step: whatever is active in the outline is active in the document, and the other way round.
 * Blocks carry `data-sync="path"`; outline entries carry `data-point="path"` (a block belongs to its nearest point).
 */
export type sync_origin = "menu" | "map" | "link" | "none"
const quote = (value: string) => value.replace(/["\\]/g, "\\$&")

export function init_sync(desk: HTMLElement, host: HTMLElement, page: () => HTMLElement | null, signal: AbortSignal) {
    let active: { path: string, element?: HTMLElement } | null = null
    const target = (path: string) => host.querySelector<HTMLElement>(`[data-sync="${quote(path)}"]`)
    const owner = (path: string): HTMLElement | null => {
        const root = page(); if (!root) return null
        const parts = path.split(".")
        for (let length = parts.length; length > 0; length--) {
            const found = root.querySelector<HTMLElement>(`.desk_side_item[data-point="${quote(parts.slice(0, length).join("."))}"]`)
            if (found) return found
        }
        return null
    }
    const calm = () => !!host.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
    function paint(origin: sync_origin): void {
        host.querySelectorAll(".is_active").forEach(node => { node.classList.remove("is_active"); node.removeAttribute("aria-current") })
        page()?.querySelectorAll(".desk_side_item.is_active").forEach(node => node.classList.remove("is_active"))
        if (!active) return
        const block = active.element && host.contains(active.element) ? active.element : target(active.path)
        if (block) {
            block.classList.add("is_active"); block.setAttribute("aria-current", "true")
            if (origin === "menu" || origin === "link") block.scrollIntoView?.({ block: "center", behavior: calm() ? "auto" : "smooth" })
        }
        const entry = owner(active.path)
        if (entry) {
            entry.classList.add("is_active")
            for (let up = entry.parentElement; up; up = up.parentElement) if (up.tagName === "DETAILS") (up as HTMLDetailsElement).open = true
            if (origin === "map" || origin === "link") entry.scrollIntoView?.({ block: "nearest" })
        }
    }
    function activate(path: string | null, origin: sync_origin, element?: HTMLElement): void {
        active = path === null ? null : { path, element }
        paint(origin)
    }
    /** Re-apply after the document was re-rendered or re-mounted; never scrolls. */
    const reapply = () => paint("none")
    const refresh = () => host.querySelectorAll<HTMLElement>("[data-sync]").forEach(node => { if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "0") })

    host.addEventListener("click", event => {
        const from = event.target as Element | null
        const link = from?.closest<HTMLAnchorElement>('a[href^="#"]')
        if (link && host.contains(link)) {
            const anchor = host.ownerDocument.getElementById(decodeURIComponent(link.getAttribute("href")!.slice(1)))
            const block = anchor?.closest<HTMLElement>("[data-sync]")
            if (anchor && block && host.contains(block)) { event.preventDefault(); activate(block.dataset.sync!, "link", block) }
            return
        }
        const block = from?.closest<HTMLElement>("[data-sync]")
        if (block && host.contains(block)) activate(block.dataset.sync!, "map", block)
    }, { signal })
    host.addEventListener("focusin", event => {
        const block = (event.target as Element | null)?.closest<HTMLElement>("[data-sync]")
        if (block && block.dataset.sync !== active?.path) activate(block.dataset.sync!, "map", block)
    }, { signal })
    desk.addEventListener("click", event => {
        const head = (event.target as Element | null)?.closest<HTMLElement>(".desk_side_item[data-point] > .desk_side_item_box > .desk_side_item_head")
        const entry = head?.closest<HTMLElement>(".desk_side_item")
        if (entry && page()?.contains(entry)) activate(entry.dataset.point!, "menu")
    }, { signal })
    return { activate, reapply, refresh }
}
