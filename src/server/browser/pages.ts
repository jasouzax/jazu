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
import { browser_page_names, parse_browser_page, type browser_page_name } from "../../../shared/browser/page_url.ts"

export { browser_page_names, parse_browser_page, type browser_page_name }
export type browser_page_action = "view" | "delete" | "manage"

const level_order: Record<Compute_Access, number> = { read: 1, write: 2, control: 3 }
const required: Record<browser_page_action, Compute_Access> = { view: "read", delete: "write", manage: "control" }

// Checks an action against a level already decided elsewhere (the hub decides it for a request, the node checks it again)
export function level_allows(level: Compute_Access | null, action: browser_page_action): boolean {
    return level !== null && level_order[level] >= level_order[required[action]]
}

export function browser_page_allowed(policy: Node_Access | undefined, actor: Compute_Actor | null, action: browser_page_action): boolean {
    return level_allows(compute_access(policy, actor), action)
}
