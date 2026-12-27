import { site_page_path } from "./root.ts"
import { init_menu_motion, init_menu_scroll } from "./menu_motion.ts"
import { state } from "../index.ts"

// Measure the actual caption contents: translations, zoom and page tabs all
// change how much room the header needs independently of viewport orientation.
export function init_header(): void {
    const header = document.getElementById("head")
    if (!header) return
    init_menu_motion()
    init_menu_scroll()
    // Dynamic tab strips and toolbars each expose one Tab stop; arrows stay within the group.
    const groups = '#head_tabs, .desk_side_tabs, [role="toolbar"], .desk_map_tool_group'
    const controls = (group: Element) => [...group.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], summary, [role="tab"]')].filter(item => !item.closest('[hidden], [inert]') && item.getClientRects().length > 0)
    const rove = () => {
        for (const group of document.querySelectorAll(groups)) {
            const list = controls(group), active = list.find(item => item === document.activeElement) ?? list.find(item => item.tabIndex === 0) ?? list[0]
            for (const item of list) { const index = item === active ? 0 : -1; if (item.getAttribute('tabindex') !== String(index)) item.tabIndex = index }
        }
    }
    new MutationObserver(rove).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'disabled', 'inert'] })
    document.addEventListener('toggle', rove, true)
    document.addEventListener('keydown', event => {
        if (event.ctrlKey || event.metaKey || event.altKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const target = event.target as HTMLElement, group = target.closest(groups)
        if (!group || target.closest('input, textarea, [contenteditable="true"]')) return
        const list = controls(group), index = list.indexOf(target)
        if (index < 0 || !list.length) return
        event.preventDefault()
        const next = list[event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (index + (event.key === 'ArrowLeft' ? -1 : 1) + list.length) % list.length]
        for (const item of list) item.tabIndex = item === next ? 0 : -1
        next.focus()
    })
    document.addEventListener('focusin', event => {
        const target = event.target as HTMLElement, group = target.closest(groups)
        if (group) for (const item of controls(group)) item.tabIndex = item === target ? 0 : -1
    })
    rove()
    let pending = false
    let footer: Element | null = null
    const sizing = new ResizeObserver(() => schedule())
    const measure_insets = () => {
        const next_footer = document.querySelector(".site_foot")
        if (next_footer !== footer) { if (footer) sizing.unobserve(footer); footer = next_footer; if (footer) sizing.observe(footer) }
        const values = {
            "--site-header-inset": header.getBoundingClientRect().height,
            "--site-taskbar-inset": parseFloat(getComputedStyle(document.body).marginBottom) || 0,
            "--site-footer-inset": footer?.getBoundingClientRect().height || 0,
        }
        for (const [name, value] of Object.entries(values)) {
            const pixels = `${value}px`, style = document.documentElement.style
            if (style.getPropertyValue(name) !== pixels) style.setProperty(name, pixels)
        }
    }
    const update = () => {
        pending = false
        sync_menu_access()
        // Cached pages can predate the generated Sitemap's icon metadata.
        const glyph = state.data?.file_icon, prefix = document.querySelector<HTMLElement>(".desk_site_map")?.dataset.sitePrefix || ""
        if (glyph) for (const link of header.querySelectorAll<HTMLAnchorElement>(".list_drop a[href]")) {
            if (link.origin !== location.origin || site_page_path(link.pathname) !== `${prefix}/sitemap`) continue
            let icon = link.querySelector<HTMLElement>(".list_drop_icon")
            if (!icon) { icon = document.createElement("span"); icon.className = "list_drop_icon"; icon.setAttribute("aria-hidden", "true"); link.prepend(icon) }
            if (!icon.textContent?.trim()) icon.textContent = glyph
        }
        measure_insets()
        header.removeAttribute("data-header-compact")
        if (document.documentElement.dataset.theme !== "default") return
        header.setAttribute("data-header-measure", "")
        const width = (selector: string) => {
            const node = header.querySelector<HTMLElement>(selector)
            if (!node || getComputedStyle(node).position === "fixed") return 0
            const style = getComputedStyle(node)
            return node.getBoundingClientRect().width + (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0)
        }
        const path = header.querySelector<HTMLElement>("#head_path")
        const breadcrumb = Math.min(path?.scrollWidth ?? 0, 12 * parseFloat(getComputedStyle(header).fontSize))
        const required = width("#head_signature") + width("#head_div") + breadcrumb + width("#head_tabs") + width("#head_tray") + width("#head_menu")
        header.removeAttribute("data-header-measure")
        header.toggleAttribute("data-header-compact", required > header.clientWidth)
    }
    const schedule = () => {
        if (!pending) { pending = true; requestAnimationFrame(update) }
    }
    const sync_menu_access = () => {
        const menu = document.getElementById("head_menu") as HTMLDetailsElement | null
        const side = document.querySelector<HTMLElement>('.desk > .desk_side')
        if (side && side.inert !== !menu?.open) side.inert = !menu?.open
        const map = document.querySelector<HTMLElement>(".desk_site_map")
        if (map) map.inert = matchMedia("(orientation: portrait)").matches && !!menu?.open
    }
    sizing.observe(header)
    new MutationObserver(schedule).observe(header, { childList: true, subtree: true, characterData: true })
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "lang"] })
    document.fonts.addEventListener("loadingdone", schedule)
    void document.fonts.ready.then(schedule)
    window.addEventListener("resize", schedule)
    document.addEventListener("jazu:page", schedule)
    document.addEventListener("jazu:background-ready", schedule)
    document.addEventListener("toggle", event => {
        const menu = event.target as HTMLDetailsElement
        if (menu.id === "head_menu") sync_menu_access()
    }, true)
    schedule()
}
