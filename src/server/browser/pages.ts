/*
 * browser:// internal pages: which page a URL names, and what a viewer may do there.
 *
 * Entities
 *   parse_browser_page       reads browser://history, browser://downloads and browser://extensions (with an optional ?q= search)
 *   browser_page_allowed     checks an action against the computer's node access (shared/node_access.ts), not a new rule set
 *
 * Rules
 *   view   needs read access: anyone allowed to open the computer's site sees history and downloads
 *   delete needs write access: forgetting history or download records changes stored data
 *   manage needs control access: installing, enabling or removing an extension runs code in that user data
 */
import { compute_access, type Compute_Access, type Compute_Actor, type Node_Access } from "../../../shared/node_access.ts"

export const browser_page_names = ["history", "downloads", "extensions"] as const
export type browser_page_name = typeof browser_page_names[number]
export type browser_page_action = "view" | "delete" | "manage"

const level_order: Record<Compute_Access, number> = { read: 1, write: 2, control: 3 }
const required: Record<browser_page_action, Compute_Access> = { view: "read", delete: "write", manage: "control" }

// browser:///name is the browser's own page; browser://chrome/name is the same page under the chrome alias;
// browser://name (the first form of this browser) is kept too. browser:/// alone is the index of pages.
export function parse_browser_page(url: string): { page: browser_page_name | "index", query: string } | null {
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

export function browser_page_allowed(policy: Node_Access | undefined, actor: Compute_Actor | null, action: browser_page_action): boolean {
    const level = compute_access(policy, actor)
    return level !== null && level_order[level] >= level_order[required[action]]
}
