/* Native desktop RPC contract. The Electron main process validates every operation before OS access. */
import type { Fs_Request } from "../protocol/wire.ts"
import type { Host_Drive } from "./computer.ts"
import { parse_browser_change, type Browser_Request } from "../browser/data.ts"
import { browser_page_names } from "../browser/page_url.ts"
import { profile_pattern } from "./views.ts"
export type { Host_Drive } from "./computer.ts"
export type Native_Rect = { x: number, y: number, width: number, height: number }
export type Native_Window = Native_Rect & { id: string, title: string, app: string, handle?: string, client?: { x: number, y: number } }
export type Wm_Backend = "i3" | "sway" | "hyprland" | "x11" | "bare"
export type Native_Audio_Start = { id: string, source: "system" | "microphone", sample_rate: 48000, channels: 2, sample_format: "s16le" }
export type Native_Audio_Chunk = { id: string, data: string, ended: boolean, error?: string }
export type Native_Network = { backend: "networkmanager" | "wpa_supplicant" | "ip", wifi: boolean, wifi_available: boolean, device?: string, devices: { device: string, type: string, state: string, connection: string }[], saved: { name: string, id: string, type: string }[], access_points: { ssid: string, signal: number, secure: boolean, active: boolean, authentication?: "open" | "psk" | "unsupported" }[] }
export type Native_Sound_Device = { id: number, name: string, active: boolean, level: number, muted: boolean }
export type Native_Sound = { outputs: Native_Sound_Device[], inputs: Native_Sound_Device[] }
export type Native_App = { id: string, name: string, group: string, icon?: string }
export type Native_Battery = { percent: number, state: string, minutes?: number }
export type Native_Drive = { path: string, name: string, size: string, mount: string, removable: boolean, detachable?: boolean }
export type Native_Devices = { bluetooth: { powered: boolean, devices: { address: string, name: string, connected: boolean }[] } | null, usb: string[], drives: Native_Drive[] }
export type Native_Session = { notices: { id: number, title: string, body: string }[], icons: { id: string, title: string, image?: string }[], error?: string }
export type Native_Input = { grid: boolean, methods: { id: string, name: string, active: boolean }[] }
export type Desktop_Request =
    | Browser_Request
    | { op: "input" }
    | { op: "input_set", grid?: boolean, method?: string }
    | { op: "input_focus" | "input_screenshot" }
    | { op: "input_key", key: string, modifiers: string[] }
    | { op: "input_text", text: string }
    | { op: "apps" | "battery" | "devices" | "session_state" }
    | { op: "launch", id: string }
    | { op: "power", action: "shutdown" | "reboot" }
    | { op: "bluetooth", action: "power_on" | "power_off" | "scan" | "connect" | "disconnect", address?: string }
    | { op: "drive", action: "mount" | "unmount" | "eject", path: string }
    | { op: "session_act", kind: "activate" | "invoke" | "close", id: string }
    | { op: "environment" }
    | { op: "info" }
    | { op: "fs", request: Fs_Request }
    | { op: "drives" }
    | { op: "clipboard_read" }
    | { op: "clipboard_write", text: string }
    | { op: "windows" }
    | { op: "place", id: string, rect: Native_Rect }
    | { op: "project", id: string, rect: Native_Rect }
    | { op: "window_visible", id: string, visible: boolean }
    | { op: "focus" | "window_close", id: string }
    | { op: "volume", level?: number, muted?: boolean }
    | { op: "key", key: string }
    | { op: "network" }
    | { op: "network_wifi", enabled: boolean }
    | { op: "network_up", id: string }
    | { op: "network_join", ssid: string, password?: string, device?: string }
    | { op: "sound" }
    | { op: "sound_set", target: "output" | "input", level?: number, muted?: boolean, device?: number }
    | { op: "audio_start", source: "system" | "microphone" }
    | { op: "audio_read", id: string }
    | { op: "audio_stop", id?: string }
// Public mode identity contains no account, paths or native device capabilities.
export type Desktop_Environment = { session: boolean }
export type Desktop_Info = { platform: string, home: string, root: string, user: string, wm: Wm_Backend | null, audio: boolean, input: boolean, audio_capture?: boolean,
    // The Host Computer: "computer" lists drives at "/" (Windows), "directory" is one tree; shell is what terminals start; agent says scripts and sites can run here
    layout?: "computer" | "directory", drives?: Host_Drive[], hostname?: string, shell?: string, agent?: boolean, views?: boolean, session?: boolean }

export function parse_desktop_request(value: unknown): Desktop_Request {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid desktop request")
    const raw = value as Record<string, any>
    const whole = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    switch (raw.op) {
        case "browser_read": case "browser_change": case "browser_install": {
            if (raw.profile !== undefined && (typeof raw.profile !== "string" || !profile_pattern.test(raw.profile))) break
            if (raw.parent_profile !== undefined && (typeof raw.parent_profile !== "string" || !profile_pattern.test(raw.parent_profile) || !raw.profile)) break
            const context = { profile: raw.profile, parent_profile: raw.parent_profile }
            if (raw.op === "browser_install" && (raw.folder === undefined || typeof raw.folder === "string" && raw.folder.startsWith("/") && raw.folder.length <= 4096 && !raw.folder.includes("\0"))) return { op: raw.op, ...context, folder: raw.folder }
            if (raw.op === "browser_change") {
                const change = parse_browser_change(raw.change)
                if (change) return { op: raw.op, ...context, change }
            }
            if (raw.op === "browser_read" && (raw.page === "index" || browser_page_names.includes(raw.page)) && (raw.query === undefined || typeof raw.query === "string" && raw.query.length <= 200)) return { op: raw.op, ...context, page: raw.page, query: raw.query }
            break
        }
        case "environment": case "info": case "windows": case "clipboard_read": case "drives": case "network": case "sound": case "apps": case "battery": case "devices": case "session_state": case "input": case "input_focus": case "input_screenshot": return { op: raw.op }
        case "input_set":
            if ((raw.grid === undefined || typeof raw.grid === "boolean") && (raw.method === undefined || typeof raw.method === "string" && raw.method.length <= 100)) return { op: raw.op, grid: raw.grid, method: raw.method }
            break
        case "input_key":
            if (typeof raw.key === "string" && /^(?:[ -~]|Backspace|Enter|Tab|Escape|Left|Right|Up|Down|Home|End|PageUp|PageDown|Insert|Delete|F(?:[1-9]|1[0-2]))$/.test(raw.key) && Array.isArray(raw.modifiers) && raw.modifiers.every((item: unknown) => ["shift", "control", "alt", "meta"].includes(item as string))) return { op: raw.op, key: raw.key, modifiers: raw.modifiers }
            break
        case "input_text":
            if (typeof raw.text === "string" && [...raw.text].length === 1 && !/\p{C}/u.test(raw.text)) return { op: raw.op, text: raw.text }
            break
        case "launch":
            if (typeof raw.id === "string" && /^[\w.+-]{1,200}$/.test(raw.id)) return { op: raw.op, id: raw.id }
            break
        case "power":
            if (raw.action === "shutdown" || raw.action === "reboot") return { op: raw.op, action: raw.action }
            break
        case "bluetooth":
            if (["power_on", "power_off", "scan"].includes(raw.action)) return { op: raw.op, action: raw.action }
            if ((raw.action === "connect" || raw.action === "disconnect") && typeof raw.address === "string" && /^(?:[\dA-F]{2}:){5}[\dA-F]{2}$/i.test(raw.address)) return { op: raw.op, action: raw.action, address: raw.address }
            break
        case "drive":
            if (["mount", "unmount", "eject"].includes(raw.action) && typeof raw.path === "string" && /^\/dev\/[\w\/-]{1,100}$/.test(raw.path)) return { op: raw.op, action: raw.action, path: raw.path }
            break
        case "session_act":
            if (["activate", "invoke", "close"].includes(raw.kind) && typeof raw.id === "string" && raw.id.length > 0 && raw.id.length <= 400) return { op: raw.op, kind: raw.kind, id: raw.id }
            break
        case "network_wifi":
            if (typeof raw.enabled === "boolean") return { op: raw.op, enabled: raw.enabled }
            break
        case "network_up":
            if (typeof raw.id === "string" && /^(?:nm:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|wpa:[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}:\d{1,8})$/.test(raw.id)) return { op: raw.op, id: raw.id }
            break
        case "network_join":
            if (typeof raw.ssid === "string" && /^(?!-)[^\0\r\n]{1,32}$/.test(raw.ssid) && new TextEncoder().encode(raw.ssid).length <= 32 && (raw.password === undefined || typeof raw.password === "string" && /^[^\0\r\n]{8,63}$/.test(raw.password)) && (raw.device === undefined || typeof raw.device === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/.test(raw.device))) return { op: raw.op, ssid: raw.ssid, password: raw.password, device: raw.device }
            break
        case "sound_set":
            if ((raw.target === "output" || raw.target === "input") && (raw.level === undefined || typeof raw.level === "number" && raw.level >= 0 && raw.level <= 1) && (raw.muted === undefined || typeof raw.muted === "boolean") && (raw.device === undefined || whole(raw.device, 1, 1000000))) return { op: raw.op, target: raw.target, level: raw.level, muted: raw.muted, device: raw.device }
            break
        case "audio_start":
            if (raw.source === "system" || raw.source === "microphone") return { op: raw.op, source: raw.source }
            break
        case "audio_read": case "audio_stop":
            if (raw.op === "audio_stop" && raw.id === undefined) return { op: raw.op }
            if (typeof raw.id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(raw.id)) return { op: raw.op, id: raw.id }
            break
        case "clipboard_write":
            if (typeof raw.text === "string" && raw.text.length <= 1024 * 1024) return { op: raw.op, text: raw.text }
            break
        case "volume":
            if ((raw.level === undefined || typeof raw.level === "number" && Number.isFinite(raw.level) && raw.level >= 0 && raw.level <= 1) && (raw.muted === undefined || typeof raw.muted === "boolean")) return { op: raw.op, level: raw.level, muted: raw.muted }
            break
        case "key":
            if (typeof raw.key === "string" && /^[A-Za-z0-9_+]{1,80}$/.test(raw.key)) return { op: raw.op, key: raw.key }
            break
        case "focus": case "window_close": case "place": case "project": case "window_visible": {
            if (typeof raw.id !== "string" || !/^(?:[0-9]{1,16}|0x[a-fA-F0-9]{1,16})$/.test(raw.id)) break
            if (raw.op === "window_visible") { if (typeof raw.visible === "boolean") return { op: raw.op, id: raw.id, visible: raw.visible }; break }
            if (raw.op !== "place" && raw.op !== "project") return { op: raw.op, id: raw.id }
            const rect = raw.rect
            if (rect && whole(rect.x, -65536, 65536) && whole(rect.y, -65536, 65536) && whole(rect.width, 1, 32768) && whole(rect.height, 1, 32768)) return { op: raw.op, id: raw.id, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } }
            break
        }
        case "fs": {
            const request = raw.request
            if (!request || typeof request !== "object" || typeof request.path !== "string" || request.path.length > 4096 || request.path.includes("\0")) break
            const path = request.path
            if (["stat", "list", "mkdir"].includes(request.op)) return { op: "fs", request: { op: request.op, path } }
            if (request.op === "read" && whole(request.offset, 0, Number.MAX_SAFE_INTEGER) && whole(request.length, 0, 384 * 1024)) return { op: "fs", request: { op: "read", path, offset: request.offset, length: request.length } }
            if (request.op === "write" && whole(request.offset, 0, Number.MAX_SAFE_INTEGER) && typeof request.data === "string" && request.data.length <= 524288 && /^[A-Za-z0-9+/]*={0,2}$/.test(request.data) && (request.truncate === undefined || typeof request.truncate === "boolean")) return { op: "fs", request: { op: "write", path, offset: request.offset, data: request.data, truncate: request.truncate } }
            if (request.op === "remove" && (request.recursive === undefined || typeof request.recursive === "boolean")) return { op: "fs", request: { op: "remove", path, recursive: request.recursive } }
            if (["copy", "rename"].includes(request.op) && typeof request.to === "string" && request.to.length <= 4096 && !request.to.includes("\0")) return { op: "fs", request: { op: request.op, path, to: request.to } }
            break
        }
    }
    throw new Error("Invalid desktop operation or arguments")
}
