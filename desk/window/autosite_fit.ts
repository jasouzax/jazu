/*
 * Names one fit request of the auto-site view: the page it is for and the size it asks for.
 * The view sends a fit only when this name changes, so a new page with the same panel size still gets its own fit.
 */
export function fit_signature(id: number, size: { width: number, height: number } | null): string {
    return size ? `${id}:${size.width}x${size.height}` : `${id}:default`
}
