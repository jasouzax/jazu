import { init_menu_motion } from "./menu_motion.ts"
import { remember_map_scroll, restore_map_scroll } from "./map_scroll.ts"

// Measure the actual caption contents: translations, zoom and page tabs all
// change how much room the header needs independently of viewport orientation.
export function init_header(): void {
    const header = document.getElementById("head")
    if (!header) return
    init_menu_motion()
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
    sizing.observe(header)
    new MutationObserver(schedule).observe(header, { childList: true, subtree: true, characterData: true })
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "lang"] })
    document.fonts.addEventListener("loadingdone", schedule)
    void document.fonts.ready.then(schedule)
    window.addEventListener("resize", schedule)
    document.addEventListener("jazu:page", schedule)
    document.addEventListener("jazu:background-ready", schedule)
    document.addEventListener("click", event => {
        if (!(event.target as Element).closest("#head_menu > summary") || !matchMedia("(orientation: portrait)").matches) return
        if (!(document.getElementById("head_menu") as HTMLDetailsElement).open) remember_map_scroll(document.querySelector(".desk_site_map"))
    }, true)
    document.addEventListener("toggle", event => {
        const menu = event.target as HTMLDetailsElement
        if (menu.id === "head_menu" && !menu.open && matchMedia("(orientation: portrait)").matches) restore_map_scroll(document.querySelector(".desk_site_map"))
    }, true)
    schedule()
}
