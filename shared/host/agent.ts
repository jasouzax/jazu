/*
 * The Host Computer's automation channel: scripts (application/auto-javascript) and sites (application/auto-site) run on the machine the desktop runs on.
 *
 * Entities
 *   Host_Automation   what the desktop (src/gui) needs from the automation browser, injected so src/gui never imports src/server
 *   Host_Output       where one attached page receives frames (text JSON, binary video/audio) and how much is still queued
 *   parse_host_frame  validates one page frame; only the scripts, sites, windows and clipboard messages of the server protocol pass
 *   Agent_Envelope    the IPC messages between the page and Electron's main process
 * Responsibilities
 *   The page speaks the same wire protocol as with a personal server, so the same views (log, start/stop, live site, input) work here.
 * Limits
 *   Terminals and files of the host do not travel this way (they use the native host process and the desktop RPC), and there is no Worker.
 */
import { client_message_types, parse_message } from "../protocol/wire.ts"

export type Host_Output = { text(frame: string): void, binary(packet: Uint8Array): void, buffered(): number }
export interface Host_Automation {
    attach(output: Host_Output): void
    detach(): void
    receive(frame: string): void
    dispose(): Promise<void>
}
export type Host_Automation_Options = {
    // Scripts `require` the packages next to this folder's package.json
    root: string
    // Folder that holds assets/audio_preload.js and assets/audio_capture.html
    directory: string
    // Browsing profile of script windows, kept apart from the desktop's own
    user_data: string
    browser_session?: (computer?: string, parent?: string) => Promise<import("electron").Session>
    // Virtual path of the page -> path on this machine
    native_path: (virtual: string) => string
}
export type Create_Host_Automation = (options: Host_Automation_Options) => Promise<Host_Automation>

export type Agent_Envelope =
    | { type: "agent", op: "open" | "close" }
    | { type: "agent", op: "send", data: string }
    | { type: "agent", op: "ack", bytes: number }
export type Agent_Reply =
    | { type: "agent_open" | "agent_closed" }
    | { type: "agent_text", data: string }
    | { type: "agent_binary", data: Uint8Array }
    | { type: "agent_error", message: string }

const allowed = new Set([...client_message_types].filter(type => /^(auto_|site_|window_|feed_|clipboard_)/.test(type)))
export function parse_host_frame(frame: unknown) {
    return typeof frame === "string" ? parse_message(frame, allowed) : null
}

export function parse_agent_envelope(value: unknown): Agent_Envelope | null {
    if (!value || typeof value !== "object") return null
    const raw = value as Record<string, unknown>
    if (raw.type !== "agent") return null
    if (raw.op === "open" || raw.op === "close") return { type: "agent", op: raw.op }
    if (raw.op === "send" && typeof raw.data === "string") return { type: "agent", op: "send", data: raw.data }
    if (raw.op === "ack" && typeof raw.bytes === "number" && Number.isFinite(raw.bytes) && raw.bytes >= 0) return { type: "agent", op: "ack", bytes: raw.bytes }
    return null
}
