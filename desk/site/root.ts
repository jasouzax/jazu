/*
 * Where the site is hosted. The generated pages are relative to their own directory, so the runtime
 * learns the site root once (the boot script resolves <meta name="jazu-root"> before any navigation can
 * change the address bar) and builds every asset, manifest and payload URL from it. The same dist
 * therefore works at "/", under "/demo/jazu/" and from file://.
 */
import { rewrite_site_url, page_pathname } from "../../shared/site_url.ts"

let cached: string | undefined

/** Absolute URL of the dist root, always ending in "/". */
export function site_root(): string {
    if (cached) return cached
    if (typeof document === "undefined") return "/"
    const stored = document.documentElement.dataset.siteRoot
    if (stored) return cached = stored
    const relative = document.querySelector<HTMLMetaElement>('meta[name="jazu-root"]')?.content
    try { return cached = new URL(relative || "./", location.href).href } catch { return cached = new URL("/", location.href).href }
}

/** "/assets/x.json" → the real URL of that file. Other URLs (absolute, relative, /api) pass through. */
export function site_url(path: string, attribute = "src"): string {
    return typeof document === "undefined" ? path : rewrite_site_url(path, site_root(), attribute)
}

/** Path of a page below the site root with its index.html hidden: "/demo/jazu/ja/x/index.html" → "/ja/x". */
export function site_page_path(pathname: string): string {
    const root = new URL(site_root()).pathname
    const below = pathname.startsWith(root) ? `/${pathname.slice(root.length)}` : pathname
    return page_pathname(below)
}

/** file:// has no server: no payload fetches, workers, service worker or API. */
export function is_file_site(): boolean {
    return typeof location !== "undefined" && location.protocol === "file:"
}

/** The real URL of a stylesheet link, even when its relative href was written for the page that first loaded. */
export function link_url(link: HTMLLinkElement): string {
    return link.dataset.siteHref ?? link.href
}

/** Anchors and media that outlive an SPA navigation keep working from any depth once their URLs are absolute. */
export function absolutize_document(root: ParentNode = document): void {
    // Stylesheet links keep their attribute (changing it would reload the sheet); their real URL is remembered beside it.
    for (const link of root.querySelectorAll<HTMLLinkElement>("link[href]")) {
        try { link.dataset.siteHref = new URL(link.getAttribute("href")!, location.href).href } catch { /* malformed */ }
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-shared-href]")) {
        try { element.setAttribute("data-shared-href", new URL(element.getAttribute("data-shared-href")!, location.href).href) } catch { /* malformed */ }
    }
    for (const [selector, attribute] of [["a[href]", "href"], ["img[src]", "src"], ["source[src]", "src"], ["video[src]", "src"], ["video[poster]", "poster"], ["audio[src]", "src"]] as const) {
        for (const element of root.querySelectorAll<HTMLElement>(selector)) {
            const value = element.getAttribute(attribute)
            if (!value || value.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//")) continue
            try { element.setAttribute(attribute, new URL(value, location.href).href) } catch { /* leave malformed values alone */ }
        }
    }
}

/** Root for code that also runs in workers (their script lives at assets/runtime/, two levels below the root). */
export function runtime_root(): string {
    return typeof document !== "undefined" ? site_root() : new URL("../../", location.href).href
}

/** On a file page location.origin is "file://", but message events report the opaque origin "null" and postMessage cannot target "file://". */
export function message_origin(): string { return location.protocol === "file:" ? "null" : location.origin }
export function message_target(): string { return location.protocol === "file:" ? "*" : location.origin }
