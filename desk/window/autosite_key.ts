/*
 * The key of one auto-site window's browser. Each window owns its browser: two windows on the same URL must not share one page.
 * The key belongs to the window, not to its URL, and stays the same while the window reconnects.
 */
export function new_window_key(): string {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 24)
}

export function window_site_key(window_key: string, profile?: string): string {
    return profile ? `${profile}.${window_key}` : window_key
}
