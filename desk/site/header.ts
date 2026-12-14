import { init_menu_motion } from "./menu_motion.ts"

// Measure the actual caption contents: translations, zoom and page tabs all
// change how much room the header needs independently of viewport orientation.
export function init_header(): void {
    const header = document.getElementById("head")
    if (!header) return
    init_menu_motion()
    let pending = false
    const update = () => {
        pending = false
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
    new ResizeObserver(schedule).observe(header)
    new MutationObserver(schedule).observe(header, { childList: true, subtree: true, characterData: true })
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "lang"] })
    document.fonts.addEventListener("loadingdone", schedule)
    void document.fonts.ready.then(schedule)
    window.addEventListener("resize", schedule)
    schedule()
}
