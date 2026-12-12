/** Ignore layout rounding and fixed workspaces when animating a page's scroll progress. */
export function background_scroll_enabled(range: number, height: number, fixed: boolean): boolean {
    return !fixed && range > Math.max(80, height * .15)
}

export function background_scroll(): { offset: number, progress: number } {
    const range = document.documentElement.scrollHeight - innerHeight
    if (!background_scroll_enabled(range, innerHeight, !!document.querySelector(".desk:not([data-auto])"))) return { offset: 0, progress: 0 }
    return { offset: Math.max(0, scrollY), progress: Math.min(1, Math.max(0, scrollY / range)) }
}
