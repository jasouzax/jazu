import type { child, vnode } from "../../../shared/vnode/vnode.tsx"
import { rewrite_site_url, url_attributes } from "../../../shared/site_url.ts"

/**
 * Returns a copy of a page's vnode tree whose site-absolute URLs are relative to the page's directory.
 * It copies instead of mutating because vnodes can be shared between pages, and a second pass over an
 * already rewritten tree would keep the first page's prefix.
 */
export function relativize(node: child, root: string): child {
    if (Array.isArray(node)) return node.map(item => relativize(item, root))
    if (node === null || typeof node !== "object" || "literal_text" in node) return node
    const vnode = node as vnode
    let attrs = vnode.attrs
    for (const [name, value] of Object.entries(attrs)) {
        if (typeof value !== "string" || !url_attributes.has(name)) continue
        const next = rewrite_site_url(value, root, name)
        if (next !== value) attrs = { ...attrs, [name]: next }
    }
    return { tag: vnode.tag, attrs, children: vnode.children.map(item => relativize(item, root)) }
}
