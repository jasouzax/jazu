/*
 * Native browser views of the Host Computer: an auto-site window on the host is a real Chromium view inside the desktop window.
 *
 * Entities
 *   View_Request   page -> Electron main: open an address, place the view on the page, show/hide it, navigate, close
 *   View_Reply     Electron main -> page: navigation state, focus, a page that wants a new window, a picture of a hidden view
 *   parse_view_request  validates every field before anything reaches Electron
 * Responsibilities
 *   The page owns the layout: it measures the placeholder element and sends its rectangle in CSS pixels; Electron applies the zoom factor.
 *   A native view always paints above the page, so the page shows it only while its desk window is the focused one and asks for a picture when it hides it.
 * Limits
 *   Addresses are plain web addresses only (http/https); a view never receives the desktop bridge and shares the Ctrl+N browser's profile.
 */
export const max_views = 16
export const max_view_address = 8192

export type View_Request =
    | { type: "view", op: "open" | "navigate", id: number, url: string }
    | { type: "view", op: "bounds", id: number, x: number, y: number, width: number, height: number }
    | { type: "view", op: "show" | "hide" | "back" | "forward" | "reload" | "stop" | "close" | "focus", id: number }

export type View_Reply =
    | { type: "view_state", id: number, url: string, title: string, loading: boolean, back: boolean, forward: boolean }
    | { type: "view_focus" | "view_gone", id: number }
    | { type: "view_popup", id: number, url: string }
    | { type: "view_snapshot", id: number, image: string }
    | { type: "view_error", id: number, message: string }

const simple = new Set(["show", "hide", "back", "forward", "reload", "stop", "close", "focus"])
const finite = (value: unknown, limit = 100_000): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit

export function parse_view_request(value: unknown): View_Request | null {
    if (!value || typeof value !== "object") return null
    const raw = value as Record<string, unknown>
    if (raw.type !== "view" || typeof raw.op !== "string") return null
    const id = raw.id
    if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 1_000_000_000) return null
    if (raw.op === "open" || raw.op === "navigate") return typeof raw.url === "string" && raw.url.length > 0 && raw.url.length <= max_view_address ? { type: "view", op: raw.op, id, url: raw.url } : null
    if (raw.op === "bounds") return finite(raw.x) && finite(raw.y) && finite(raw.width) && finite(raw.height) && raw.width >= 0 && raw.height >= 0 ? { type: "view", op: "bounds", id, x: raw.x, y: raw.y, width: raw.width, height: raw.height } : null
    if (simple.has(raw.op)) return { type: "view", op: raw.op as "show", id }
    return null
}
