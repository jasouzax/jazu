/** Reflow once, then animate the menu and workspace with compositor transforms. */
export function init_menu_motion(): void {
    let cleanup = () => {}
    document.addEventListener("click", event => {
        if (!(event.target as Element).closest("#head_menu > summary") || !matchMedia("(orientation: landscape)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return
        const menu = document.getElementById("head_menu") as HTMLDetailsElement
        const desk = document.querySelector<HTMLElement>(".desk[data-site-desk]")
        const side = desk?.querySelector<HTMLElement>(":scope > .desk_side")
        if (!desk || !side) return
        const opening = !menu.open
        const entries = [...desk.querySelectorAll<HTMLElement>(":scope > .desk_side, :scope > .desk_site_map, :scope > .desk_map_view, :scope > .desk_wbox")]
            .filter(node => node.getClientRects().length).map(node => ({ node, before: node.getBoundingClientRect() }))
        cleanup()
        const width = side.style.width
        const frame = requestAnimationFrame(() => {
            if (!desk.isConnected || menu.open !== opening) return
            const effects: Animation[] = []
            for (const { node, before } of entries) {
                if (node === side) {
                    if (!opening) side.style.width = `${before.width}px`
                    const distance = opening ? -side.getBoundingClientRect().width : -before.width
                    effects.push(side.animate([{ transform: `translateX(${opening ? distance : 0}px)` }, { transform: `translateX(${opening ? 0 : distance}px)` }], { duration: 250, easing: "ease", fill: "both" }))
                } else {
                    const after = node.getBoundingClientRect()
                    if (!after.width || !after.height) continue
                    effects.push(node.animate([
                        { transformOrigin: "top left", transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width}, ${before.height / after.height})` },
                        { transformOrigin: "top left", transform: "none" },
                    ], { duration: 250, easing: "ease", fill: "both" }))
                }
            }
            const release = () => { effects.forEach(effect => effect.cancel()); side.style.width = width }
            cleanup = release
            void Promise.allSettled(effects.map(effect => effect.finished)).then(() => { if (cleanup === release) { release(); cleanup = () => {} } })
        })
        cleanup = () => cancelAnimationFrame(frame)
    }, true)
}

/** The open portrait menu replaces the page in the document scroll: start it at the top and give the page its place back on close. */
export function init_menu_scroll(): void {
    let page_top = 0
    // Capture phase: read the position before <details> toggles and the page changes height.
    document.addEventListener("click", event => {
        if (!(event.target as Element).closest("#head_menu > summary") || !matchMedia("(orientation: portrait)").matches) return
        const opening = !(document.getElementById("head_menu") as HTMLDetailsElement).open
        if (opening) page_top = scrollY
        requestAnimationFrame(() => scrollTo({ top: opening ? 0 : page_top, behavior: "instant" }))
    }, true)
}
