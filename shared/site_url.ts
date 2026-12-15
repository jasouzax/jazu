/*
 * Multi-purpose dist: one rule turns a site-absolute path ("/assets/x.css", "/projects/") into a URL
 * relative to wherever the site is actually hosted. At build time `root` is a relative prefix ("../../")
 * computed from the page's depth; in the browser it is the absolute URL of the site root, so the same
 * dist works at "/", under a sub path such as "/demo/jazu/", and from file:// .
 *
 * Page links always name their index.html, because file:// cannot resolve a directory. The browser
 * hides the suffix again with history.replaceState; SEO URLs are built from base_url elsewhere and
 * never contain it.
 */

export const url_attributes: ReadonlySet<string> = new Set(["href", "src", "poster", "srcset", "xlink:href", "data-shared-href", "data-theme-switch", "data-desk-shell"])

export function is_site_path(value: string): boolean {
    return value.startsWith("/") && !value.startsWith("//")
}

/** API routes belong to the origin's Worker, not to the static dist, so they stay origin-absolute. */
function stays_absolute(path: string): boolean {
    return path === "/api" || path.startsWith("/api/") || path.startsWith("/_git/")
}

export function rewrite_site_url(value: string, root: string, attribute = "src"): string {
    if (attribute === "srcset") return value.split(",").map(part => {
        const trimmed = part.trim(), space = trimmed.search(/\s/)
        return space < 0 ? rewrite_site_url(trimmed, root) : rewrite_site_url(trimmed.slice(0, space), root) + trimmed.slice(space)
    }).join(", ")
    if (!is_site_path(value)) return value
    const split = value.search(/[?#]/)
    let path = split < 0 ? value : value.slice(0, split)
    const rest = split < 0 ? "" : value.slice(split)
    if (stays_absolute(path)) return value
    // A last segment without an extension is a generated page (a directory holding index.html).
    if (attribute === "href" && !path.slice(path.lastIndexOf("/") + 1).includes(".")) path = (path.endsWith("/") ? path : `${path}/`) + "index.html"
    return root + path.slice(1) + rest
}

/** "/projects/x/index.html" and "/projects/x" both name the page "/projects/x/". */
export function page_pathname(pathname: string): string {
    return pathname.replace(/\/index\.html$/i, "/").replace(/(?<=.)\/$/, "")
}

/** Relative prefix from a generated page's directory to the dist root: "/" → "./", "/ja/x/" → "../../". */
export function root_prefix(url: string): string {
    const depth = url.split("/").filter(Boolean).length
    return depth === 0 ? "./" : "../".repeat(depth)
}

/**
 * CSS files resolve url() against themselves, not the page. Rewrites site-absolute references in a
 * stylesheet that lives at `file` (relative to the dist root) so it works at any hosting path.
 */
export function localize_css(css: string, file: string): string {
    const depth = file.split("/").length - 1
    const root = depth === 0 ? "./" : "../".repeat(depth)
    return css.replace(/url\(\s*(["']?)(\/(?!\/)[^"')]*)\1\s*\)/g, (_whole, quote: string, path: string) => `url(${quote}${rewrite_site_url(path, root)}${quote})`)
}

/** Site-absolute url() references left in CSS that is inlined into every page (where a relative path would differ per page). */
export function absolute_css_urls(css: string): string[] {
    return [...css.matchAll(/url\(\s*["']?(\/(?!\/)[^"')]*)["']?\s*\)/g)].map(match => match[1])
}
