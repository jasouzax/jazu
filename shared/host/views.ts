/*
 * Native browser views of the Host Computer: an auto-site window on the host is a real Chromium view inside the desktop window.
 *
 * Entities
 *   View_Request   page -> Electron main: open an address, place the view on the page, show/hide it, navigate, close
 *   View_Reply     Electron main -> page: navigation state, focus, a page that wants a new window, a picture of a hidden view
 *   parse_view_request  validates every field before anything reaches Electron
 * Responsibilities
 *   The page owns the layout: it measures the placeholder element and sends its rectangle in CSS pixels; Electron applies the zoom factor.
 *   Native views paint above the page. Menus, dialogs and covered/minimized desk windows hide them temporarily and retain a picture.
 *   view_focus reports native pointer activation; programmatic focus commands never echo back as a desk selection.
 * Limits
 *   Addresses are HTTP(S) or recognized internal browser pages. Each compute owns its profile; views never receive the desktop bridge.
 */
export const max_views = 16
export const max_view_address = 8192
export const max_profiles = 64
export const profile_pattern = /^[a-z0-9][a-z0-9_-]{0,63}$/
export const browser_context_actions = ["back", "forward", "reload", "copy", "cut", "paste", "selectAll", "open_link", "copy_link", "download", "dismiss"] as const
export type Browser_Context_Action = typeof browser_context_actions[number]
export type Browser_Context = { x: number, y: number, back: boolean, forward: boolean, copy: boolean, cut: boolean, paste: boolean, editable: boolean, link: string, media: string }
export type Browser_Dialog = { kind: "alert" | "confirm" | "prompt" | "beforeunload" | "permission", origin: string, message: string, initial?: string }

export type View_Request =
    | { type: "view", op: "devtools", id: number, target: number }
    | { type: "view", op: "context", id: number, token: number, action: Browser_Context_Action }
    | { type: "view", op: "dialog", id: number, token: number, accept: boolean, value?: string }
    | { type: "view", op: "pick", id: number, token: number, paths: string[] | null }
    // `profile` names the browser profile (cookies, logins, storage) of a computer; none is the desktop's own browser profile
    | { type: "view", op: "open", id: number, url: string, profile?: string, parent_profile?: string }
    | { type: "view", op: "navigate", id: number, url: string }
    // Erase everything a profile stored (a deleted computer)
    | { type: "view", op: "forget", profile: string }
    | { type: "view", op: "fork", profile: string, parent_profile: string }
    | { type: "view", op: "bounds", id: number, x: number, y: number, width: number, height: number }
    | { type: "view", op: "show" | "hide" | "back" | "forward" | "reload" | "stop" | "close" | "focus", id: number }

export type View_Reply =
    | { type: "view_cancel", id: number, token: number }
    | { type: "view_context", id: number, token: number, context: Browser_Context }
    | { type: "view_dialog", id: number, token: number, dialog: Browser_Dialog }
    | { type: "view_picker", id: number, token: number, directory: boolean, multiple: boolean }
    | { type: "view_state", id: number, url: string, title: string, loading: boolean, back: boolean, forward: boolean }
    | { type: "view_focus" | "view_gone" | "view_download", id: number }
    | { type: "view_popup", id: number, url: string }
    | { type: "view_snapshot", id: number, image: string }
    | { type: "view_error", id: number, message: string }

const simple = new Set(["show", "hide", "back", "forward", "reload", "stop", "close", "focus"])
const finite = (value: unknown, limit = 100_000): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit

export function parse_view_request(value: unknown): View_Request | null {
    if (!value || typeof value !== "object") return null
    const raw = value as Record<string, unknown>
    if (raw.type !== "view" || typeof raw.op !== "string") return null
    if (raw.op === "forget") return typeof raw.profile === "string" && profile_pattern.test(raw.profile) ? { type: "view", op: "forget", profile: raw.profile } : null
    if (raw.op === "fork") return typeof raw.profile === "string" && profile_pattern.test(raw.profile) && typeof raw.parent_profile === "string" && profile_pattern.test(raw.parent_profile) && raw.parent_profile !== raw.profile ? { type: "view", op: "fork", profile: raw.profile, parent_profile: raw.parent_profile } : null
    const id = raw.id
    if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 1_000_000_000) return null
    if (raw.op === "devtools") return typeof raw.target === "number" && Number.isInteger(raw.target) && raw.target >= 1 && raw.target <= 1_000_000_000 && raw.target !== id ? { type: "view", op: "devtools", id, target: raw.target } : null
    if (["context", "dialog", "pick"].includes(raw.op)) {
        if (!Number.isSafeInteger(raw.token) || Number(raw.token) < 1) return null
        const token = Number(raw.token)
        if (raw.op === "context" && browser_context_actions.includes(raw.action as Browser_Context_Action)) return { type: "view", op: "context", id, token, action: raw.action as Browser_Context_Action }
        if (raw.op === "dialog" && typeof raw.accept === "boolean" && (raw.value === undefined || typeof raw.value === "string" && raw.value.length <= 16384)) return { type: "view", op: "dialog", id, token, accept: raw.accept, value: raw.value as string | undefined }
        if (raw.op === "pick" && (raw.paths === null || Array.isArray(raw.paths) && raw.paths.length <= 128 && raw.paths.every(path => typeof path === "string" && path.startsWith("/") && path.length <= 4096 && !/[\x00-\x1f]/.test(path)))) return { type: "view", op: "pick", id, token, paths: raw.paths as string[] | null }
        return null
    }
    if (raw.op === "open" || raw.op === "navigate") {
        if (typeof raw.url !== "string" || raw.url.length === 0 || raw.url.length > max_view_address) return null
        if (raw.op === "navigate") return { type: "view", op: "navigate", id, url: raw.url }
        if (raw.profile === undefined) return { type: "view", op: "open", id, url: raw.url }
        if (typeof raw.profile !== "string" || !profile_pattern.test(raw.profile)) return null
        if (raw.parent_profile !== undefined && (typeof raw.parent_profile !== "string" || !profile_pattern.test(raw.parent_profile) || raw.parent_profile === raw.profile)) return null
        return { type: "view", op: "open", id, url: raw.url, profile: raw.profile, ...(typeof raw.parent_profile === "string" ? { parent_profile: raw.parent_profile } : {}) }
    }
    if (raw.op === "bounds") return finite(raw.x) && finite(raw.y) && finite(raw.width) && finite(raw.height) && raw.width >= 0 && raw.height >= 0 ? { type: "view", op: "bounds", id, x: raw.x, y: raw.y, width: raw.width, height: raw.height } : null
    if (simple.has(raw.op)) return { type: "view", op: raw.op as "show", id }
    return null
}
