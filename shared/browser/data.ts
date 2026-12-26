/* Browser page data and native runtime contracts shared by the desk, GUI and BROWSER bundle.
 * Persistence and Electron behavior remain in src/server/browser; this module only validates messages. */
import type { Session, WebContents } from "electron"
import type { browser_page_target } from "./page_url.ts"

export type Browser_Change =
    | { kind: "history_remove" | "download_remove" | "extension_remove", id: string }
    | { kind: "history_clear" }
    | { kind: "extension_enabled", id: string, enabled: boolean }
export type Browser_Page_Result =
    | { ok: false, reason: "not_a_browser_page" | "forbidden" }
    | { ok: true, page: "index", pages: readonly string[] }
    | { ok: true, page: "history", entries: { id: string, url: string, title: string, visited: number }[] }
    | { ok: true, page: "downloads", entries: { id: string, filename: string, url: string, state: string }[] }
    | { ok: true, page: "extensions", entries: { id: string, name: string, version: string, enabled: boolean }[] }
export type Browser_Data = {
    read(page: browser_page_target, query?: string): Promise<Browser_Page_Result>
    change(change: Browser_Change): Promise<void>
    install?(): Promise<void>
    confirm?(message: string): Promise<boolean>
}
export type Browser_Request = ({ profile?: string, parent_profile?: string } & (
    | { op: "browser_read", page: browser_page_target, query?: string }
    | { op: "browser_change", change: Browser_Change }
    | { op: "browser_install", folder?: string }
))
export interface Native_Browser_Records {
    observe(contents: WebContents): Promise<void>
    read(profile: Session, page: browser_page_target, query?: string): Promise<Browser_Page_Result>
    change(profile: Session, change: Browser_Change): Promise<void>
    install(profile: Session, folder: string): Promise<void>
    clear(profile: Session): Promise<void>
}
export type Native_Browser_Options = { download_directory?: () => string }

export function parse_browser_change(value: unknown): Browser_Change | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null
    const raw = value as Record<string, unknown>
    if (raw.kind === "history_clear") return { kind: raw.kind }
    if (typeof raw.id !== "string" || !raw.id || raw.id.length > 128) return null
    if (raw.kind === "extension_enabled" && typeof raw.enabled === "boolean") return { kind: raw.kind, id: raw.id, enabled: raw.enabled }
    if (raw.kind === "history_remove" || raw.kind === "download_remove" || raw.kind === "extension_remove") return { kind: raw.kind, id: raw.id }
    return null
}
