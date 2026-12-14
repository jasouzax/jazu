/** One options strip per menu, outside the entries feed at the bottom of the side. */
import { state } from "../index.ts"
export function option_button(label: string, icon: string, run?: () => void): HTMLButtonElement {
    const button = document.createElement("button"); button.type = "button"; button.title = label
    const glyph = document.createElement("span"); glyph.className = "desk_files_icon"; glyph.setAttribute("aria-hidden", "true")
    glyph.textContent = state.data?.icons?.[icon] || state.data?.icons?.window || ""
    const caption = document.createElement("span"); caption.textContent = label
    button.append(glyph, caption); if (run) button.addEventListener("click", run)
    return button
}
export function option_group(label: string, ...buttons: HTMLElement[]): HTMLElement {
    const group = document.createElement("div"); group.className = "desk_option_group"
    const caption = document.createElement("span"); caption.className = "desk_option_caption"; caption.textContent = label || "\u00a0"
    caption.toggleAttribute("data-empty", !label)
    const row = document.createElement("div"); row.className = "desk_option_buttons"; row.append(...buttons)
    group.append(caption, row); return group
}
export function mount_options(page: HTMLElement, bar: HTMLElement): () => void {
    const side = page.closest<HTMLElement>(".desk_side")!
    for (const previous of side.querySelectorAll<HTMLElement>(":scope > [data-options-for]")) if (previous.dataset.optionsFor === (page.dataset.path || "")) previous.remove()
    bar.classList.add("desk_menu_options"); bar.dataset.optionsFor = page.dataset.path || ""
    bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Options")
    side.append(bar)
    const sync = () => {
        const active = side.querySelector<HTMLDetailsElement>(".desk_side_tabs_drop[open]")
        bar.hidden = active?.dataset.path !== page.dataset.path
    }
    const controller = new AbortController()
    side.addEventListener("toggle", sync, { capture: true, signal: controller.signal })
    sync()
    return () => { controller.abort(); bar.remove() }
}

export function init_menu_options(desk: HTMLElement): () => void {
    const releases: (() => void)[] = []
    const side = desk.querySelector<HTMLElement>(".desk_side")!
    let frame = 0
    const fit = () => {
        frame = 0
        const tabs = side.querySelector<HTMLElement>(".desk_side_tabs_ul")
        if (tabs) {
            for (const summary of tabs.querySelectorAll<HTMLElement>("summary")) {
                for (const icon of summary.querySelectorAll<HTMLElement>(':scope > [aria-hidden="true"]')) {
                    if (!icon.classList.contains("desk_menu_tab_icon")) icon.classList.add("desk_menu_tab_icon")
                }
                if (!summary.querySelector(".desk_menu_tab_name")) {
                    const label = document.createElement("span"); label.className = "desk_menu_tab_name"
                    for (const node of [...summary.childNodes]) if (node.nodeType === Node.TEXT_NODE) label.append(node)
                    summary.append(label); summary.title ||= label.textContent || ""
                }
            }
            tabs.dataset.labels = "all"
            if (tabs.scrollWidth > tabs.clientWidth + 1) {
                tabs.dataset.labels = "active"
                if (tabs.scrollWidth > tabs.clientWidth + 1) tabs.dataset.labels = "none"
            }
        }
        for (const bar of side.querySelectorAll<HTMLElement>(".desk_menu_options:not([hidden])")) {
            delete bar.dataset.compact
            const row = bar.querySelector<HTMLElement>(".desk_files_buttons")
            if (row && bar.scrollWidth > bar.clientWidth + 1) {
                bar.dataset.compact = "labels"
                if (bar.scrollWidth > bar.clientWidth + 1) bar.dataset.compact = "unavailable"
            }
        }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(fit) }
    const scan = () => {
        for (const page of desk.querySelectorAll<HTMLElement>(".desk_side_page")) {
            if (page.dataset.path === "desk:conversion") continue
            if ([...desk.querySelectorAll<HTMLElement>("[data-options-for]")].some(bar => bar.dataset.optionsFor === (page.dataset.path || ""))) continue
            const bar = document.createElement("div"), row = document.createElement("div")
            row.className = "desk_files_buttons"
            const foot = page.querySelector<HTMLElement>(":scope > .desk_menu_foot")
            if (foot) { row.append(option_group("", ...[...foot.children] as HTMLElement[])); foot.remove() }
            bar.append(row); releases.push(mount_options(page, bar))
        }
        schedule()
    }
    const observer = new MutationObserver(scan)
    observer.observe(side, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "hidden", "disabled"] })
    const resize = new ResizeObserver(schedule); resize.observe(side)
    document.fonts.addEventListener("loadingdone", schedule)
    scan()
    return () => { observer.disconnect(); resize.disconnect(); document.fonts.removeEventListener("loadingdone", schedule); cancelAnimationFrame(frame); releases.forEach(release => release()) }
}
