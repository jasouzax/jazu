/** Document scroll belongs to the selected site, even while windows cover it. */
const positions = new WeakMap<HTMLElement, { top: number, url: string }>()

export function remember_map_scroll(map: HTMLElement | null): void {
    if (map && !map.hidden && map.getClientRects().length) positions.set(map, { top: scrollY, url: location.href })
}

export function restore_map_scroll(map: HTMLElement | null): void {
    const saved = map && positions.get(map)
    if (!map || !saved) return
    requestAnimationFrame(() => {
        if (map.isConnected && !map.hidden && map.getClientRects().length && location.href === saved.url) scrollTo({ top: saved.top, behavior: "instant" })
    })
}
