/*
 * The Host Computer's scripts and sites as the page sees them: the same Server_Link and Window_Store as a personal server, over Electron's IPC.
 *
 * Entities
 *   Host_Socket      a Socket_Like whose frames travel in {type:"agent"} envelopes (the preload relays them to Electron's main process)
 *   start_host_agent opens the link once the desktop says automation is available; stop_host_agent closes it
 *   host_link / host_windows   the link and the Window_Store of the Host Computer (null / empty until then)
 *   agent_for        which agent (host or personal server) an auto-javascript or auto-site window belongs to
 * Responsibilities
 *   A window belongs to the compute that was selected when it showed its file; `host:window:<id>` always belongs to the host.
 *   Every binary frame is acknowledged so Electron can drop pictures instead of queueing them for a slow page.
 * Limits
 *   Only exists in the Electron desktop; ordinary browsers never create a socket here.
 */
import { Server_Link, type Socket_Like } from "../server/link.ts"
import { Window_Store } from "../server/windows.ts"
import { heartbeat_ping } from "../../shared/protocol/wire.ts"

export const host_compute_id = "host-computer"
export const is_host_compute = (id: string): boolean => id === host_compute_id || id.startsWith(`${host_compute_id}:`)

export const host_windows = new Window_Store()
let link: Server_Link | null = null
const listeners = new Set<(link: Server_Link | null) => void>()

export function host_link(): Server_Link | null { return link }
export function on_host_link(listener: (link: Server_Link | null) => void): () => void { listeners.add(listener); return () => { listeners.delete(listener) } }
const announce = () => { for (const listener of [...listeners]) listener(link) }

type Post = (message: unknown) => void
const post: Post = message => window.postMessage({ channel: "jazu-host", direction: "to_host", message }, location.origin)

export class Host_Socket implements Socket_Like {
    static active: Host_Socket | null = null
    readyState = 0
    binaryType = "arraybuffer"
    onopen: (() => void) | null = null
    onclose: (() => void) | null = null
    onerror: (() => void) | null = null
    onmessage: ((event: { data: unknown }) => void) | null = null
    readonly #post: Post
    constructor(send: Post = post) {
        this.#post = send
        Host_Socket.active?.end()
        Host_Socket.active = this
        this.#post({ type: "agent", op: "open" })
    }
    send(data: string): void {
        // The heartbeat only matters across a network
        if (data === heartbeat_ping || this.readyState !== 1) return
        this.#post({ type: "agent", op: "send", data })
    }
    close(): void { if (this.readyState === 3) return; this.#post({ type: "agent", op: "close" }); this.end() }
    // Called with every message of the host channel
    deliver(message: { type?: string, data?: unknown, message?: unknown }): void {
        switch (message.type) {
            case "agent_open": this.readyState = 1; this.onopen?.(); break
            case "agent_text": this.onmessage?.({ data: message.data }); break
            case "agent_binary": {
                const bytes = message.data as Uint8Array
                const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
                this.onmessage?.({ data: buffer })
                this.#post({ type: "agent", op: "ack", bytes: bytes.byteLength })
                break
            }
            case "agent_error": this.onerror?.(); this.end(); break
            case "agent_closed": this.end(); break
        }
    }
    end(): void {
        if (this.readyState === 3) return
        this.readyState = 3
        if (Host_Socket.active === this) Host_Socket.active = null
        this.onclose?.()
    }
}

let listening = false
function listen(): void {
    if (listening || typeof window === "undefined") return
    listening = true
    window.addEventListener("message", event => {
        if (event.source !== window || event.origin !== location.origin || event.data?.channel !== "jazu-host" || event.data.direction !== "to_page") return
        const message = event.data.message
        if (typeof message?.type === "string" && message.type.startsWith("agent_")) Host_Socket.active?.deliver(message)
    })
}

export function start_host_agent(make: (url: string) => Socket_Like = () => new Host_Socket()): Server_Link {
    listen()
    if (link) return link
    const current = new Server_Link({ url: "jazu-host:agent", make_socket: make })
    link = current
    for (const type of ["windows", "window_added", "window_updated", "window_removed"]) current.on(type, message => host_windows.apply(message))
    current.on("disconnected", () => host_windows.clear())
    current.on_state(() => { if (current.connected) current.send({ t: "auto_state" }) })
    current.open()
    announce()
    return current
}

export function stop_host_agent(): void {
    const current = link
    if (!current) return
    link = null
    current.close()
    host_windows.clear()
    announce()
}

export type Agent_Context = { link: Server_Link, windows: Window_Store, host: boolean }
export type Agent_Deps = { selected: () => string, ancestor?: (id: string) => string, owner: () => { link: Server_Link, windows: Window_Store } | null }

const stamps = new WeakMap<object, { path: string, compute: string }>()
// The computer a file was opened from: decided when it is first shown, so changing the selected computer later does not move a window
export function compute_of(item: { path: string }, selected: () => string, owner?: string): string {
    const path = item.path.trim()
    if (owner) { stamps.set(item, { path, compute: owner }); return owner }
    if (path.startsWith("host:window:")) return host_compute_id
    const stamp = stamps.get(item)
    if (stamp?.path === path) return stamp.compute
    const compute = selected()
    stamps.set(item, { path, compute })
    return compute
}

export function pick_agent(item: { path: string }, deps: Agent_Deps): Agent_Context | null {
    const path = item.path.trim()
    const compute = compute_of(item, deps.selected)
    const host = path.startsWith("host:window:") || (!path.startsWith("server:window:") && is_host_compute(deps.ancestor?.(compute) ?? compute))
    if (host) {
        if (link) return { link, windows: host_windows, host: true }
        const owner = deps.owner()
        return owner ? { ...owner, host: true } : null
    }
    const owner = deps.owner()
    return owner ? { ...owner, host: false } : null
}
