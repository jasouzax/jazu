/*
 * Data behind the browser:// pages, with the access check applied before any record is read or changed.
 *
 * Entities
 *   read_browser_page     the entries of browser://history, browser://downloads or browser://extensions for a viewer
 *   change_browser_page   forgets a history or download record, or enables, disables or removes an extension
 *
 * Rules
 *   Reading needs view access, changing needs the level that pages.ts names for the action. A refusal is a result for reads
 *   and an error for changes; nothing is read or written first.
 *   The desk UI and the API both go through these functions, so the rule is written once.
 */
import type { Compute_Actor, Node_Access } from "../../../shared/node_access.ts"
import { browser_page_allowed, browser_page_names, level_allows, parse_browser_page, type browser_page_action, type browser_page_name } from "./pages.ts"
import type { Compute_Access } from "../../../shared/node_access.ts"
import { history_for, downloads_for, extensions_for, extensions_changed } from "./records_hub.ts"
import type { History_Entry } from "./history.ts"
import type { Download_Entry } from "./downloads.ts"
import type { Extension_Record } from "./extensions.ts"

export type Access = { policy: Node_Access | undefined, actor: Compute_Actor | null } | { level: Compute_Access | null }
export type Page_Result =
    | { ok: false, reason: "not_a_browser_page" | "forbidden" }
    | { ok: true, page: "history", entries: History_Entry[] }
    | { ok: true, page: "downloads", entries: Download_Entry[] }
    | { ok: true, page: "extensions", entries: Extension_Record[] }
    | { ok: true, page: "index", pages: readonly browser_page_name[] }

export type Page_Change =
    | { kind: "history_remove", id: string }
    | { kind: "history_clear" }
    | { kind: "download_remove", id: string }
    | { kind: "extension_enabled", id: string, enabled: boolean }
    | { kind: "extension_remove", id: string }

const change_action: Record<Page_Change["kind"], browser_page_action> = {
    history_remove: "delete", history_clear: "delete", download_remove: "delete",
    extension_enabled: "manage", extension_remove: "manage",
}

function allowed(access: Access, action: browser_page_action): boolean {
    return "level" in access ? level_allows(access.level, action) : browser_page_allowed(access.policy, access.actor, action)
}

export async function read_browser_page(url: string, user_data: string, access: Access, query = ""): Promise<Page_Result> {
    const parsed = parse_browser_page(url)
    if (!parsed) return { ok: false, reason: "not_a_browser_page" }
    if (!allowed(access, "view")) return { ok: false, reason: "forbidden" }
    if (parsed.page === "index") return { ok: true, page: "index", pages: browser_page_names }
    if (parsed.page === "history") return { ok: true, page: "history", entries: await history_for(user_data).list(query || parsed.query) }
    if (parsed.page === "downloads") return { ok: true, page: "downloads", entries: await downloads_for(user_data).list() }
    return { ok: true, page: "extensions", entries: await extensions_for(user_data).list() }
}

export async function change_browser_page(change: Page_Change, user_data: string, access: Access): Promise<void> {
    if (!allowed(access, change_action[change.kind])) throw new Error("Not allowed to change this browser page")
    if (change.kind === "history_remove") return history_for(user_data).remove(change.id)
    if (change.kind === "history_clear") return history_for(user_data).clear()
    if (change.kind === "download_remove") return downloads_for(user_data).remove(change.id)
    if (change.kind === "extension_enabled") await extensions_for(user_data).set_enabled(change.id, change.enabled)
    else await extensions_for(user_data).remove(change.id)
    extensions_changed(user_data)
}
