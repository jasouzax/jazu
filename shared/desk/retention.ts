/** Retain changed resources together with their split/merge dependencies. */
export function retained_windows<T extends { parent: T | null, sources?: T[] }>(windows: T[], changed: (item: T) => boolean): Set<T> {
    const retained = new Set<T>()
    const visit = (item: T) => {
        if (retained.has(item)) return
        retained.add(item)
        if (item.parent) visit(item.parent)
        for (const source of item.sources || []) visit(source)
    }
    for (const item of windows) if (changed(item)) visit(item)
    return retained
}
