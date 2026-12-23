/*
 * The browser:// addresses of the browser's own pages, shared by the server (access and data) and the desk (the window that shows them).
 *
 * Forms
 *   browser:///name          the browser's own page (name: history, downloads, extensions)
 *   browser://chrome/name    the same page under the chrome alias
 *   browser://name           the first form of this browser, still read
 *   browser:///              the index of pages
 */
export const browser_page_names = ["history", "downloads", "extensions"] as const
export type browser_page_name = typeof browser_page_names[number]
export type browser_page_target = browser_page_name | "index"

export function parse_browser_page(url: string): { page: browser_page_target, query: string } | null {
    let parsed: URL
    try { parsed = new URL(url) } catch { return null }
    if (parsed.protocol !== "browser:") return null
    const query = parsed.searchParams.get("q") ?? ""
    const segments = parsed.pathname.split("/").filter(Boolean)
    const host = parsed.hostname
    if (host === "" || host === "chrome") {
        if (segments.length === 0) return { page: "index", query: "" }
        if (segments.length !== 1) return null
        return (browser_page_names as readonly string[]).includes(segments[0]) ? { page: segments[0] as browser_page_name, query } : null
    }
    if (!(browser_page_names as readonly string[]).includes(host) || segments.length !== 0) return null
    return { page: host as browser_page_name, query }
}

export function browser_page_url(page: browser_page_target): string {
    return page === "index" ? "browser:///" : `browser:///${page}`
}

// The links of the index page, in the order the pages are listed
export function browser_index_links(): { name: browser_page_name, url: string }[] {
    return browser_page_names.map(name => ({ name, url: browser_page_url(name) }))
}

// Paths of the browser page API: the desk asks the hub for a page's data, or for a change, about one computer.
// A missing node means the personal server.
function browser_api_params(computer: string, node?: string, query = ""): URLSearchParams {
    const params = new URLSearchParams({ computer })
    if (node) params.set("node", node)
    if (query) params.set("q", query)
    return params
}

export function browser_api_path(page: browser_page_target, computer: string, node?: string, query = ""): string {
    return `/api/_/browser/pages/${page}?${browser_api_params(computer, node, query)}`
}

export function browser_change_path(computer: string, node?: string): string {
    return `/api/_/browser/change?${browser_api_params(computer, node)}`
}
