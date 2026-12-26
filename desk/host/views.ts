/*
 * The page's side of the Host Computer's native browser views (messages: shared/host/views.ts).
 *
 * Entities
 *   Views_Client     sends view requests and routes each reply to the view it belongs to
 *   views_client     the one client of this page, over the pinned jazu-host channel
 *   set_views_ready  the desktop says whether it can place native views (Electron only)
 * Responsibilities
 *   Replies are filtered by id; a listener is removed when its view closes. The channel is the same one the terminal and automation use.
 */
import type { View_Reply, View_Request } from "../../shared/host/views.ts"

export type View_Listener = (reply: View_Reply) => void
export type View_Id_Request = Extract<View_Request, { op: "show" }>["op"] | "navigate"

export class Views_Client {
    readonly #post: (message: View_Request) => void
    readonly #listeners = new Map<number, View_Listener>()
    #next = 1
    constructor(post: (message: View_Request) => void) { this.#post = post }
    open(url: string, listener: View_Listener, profile?: string, parent_profile?: string): number {
        const id = this.#next++
        this.#listeners.set(id, listener)
        this.#post(profile ? { type: "view", op: "open", id, url, profile, ...(parent_profile ? { parent_profile } : {}) } : { type: "view", op: "open", id, url })
        return id
    }
    devtools(target: number, listener: View_Listener): number {
        const id = this.#next++
        this.#listeners.set(id, listener)
        this.#post({ type: "view", op: "devtools", id, target })
        return id
    }
    bounds(id: number, x: number, y: number, width: number, height: number): void { this.#post({ type: "view", op: "bounds", id, x, y, width, height }) }
    navigate(id: number, url: string): void { this.#post({ type: "view", op: "navigate", id, url }) }
    command(id: number, op: "show" | "hide" | "back" | "forward" | "reload" | "stop" | "focus"): void { this.#post({ type: "view", op, id }) }
    respond(request: Extract<View_Request, { op: "context" | "dialog" | "pick" }>): void { this.#post(request) }
    // A deleted computer: its browser profile is erased and its views close
    forget(profile: string): void { this.#post({ type: "view", op: "forget", profile }) }
    fork(profile: string, parent_profile: string): void { this.#post({ type: "view", op: "fork", profile, parent_profile }) }
    close(id: number): void {
        if (!this.#listeners.delete(id)) return
        this.#post({ type: "view", op: "close", id })
    }
    // A reply from Electron; true when a view of this page took it
    handle(reply: View_Reply): boolean {
        const listener = this.#listeners.get(reply.id)
        if (!listener) return false
        if (reply.type === "view_gone") this.#listeners.delete(reply.id)
        listener(reply)
        return true
    }
    get count(): number { return this.#listeners.size }
}

let ready = false
let client: Views_Client | null = null
export const views_ready = (): boolean => ready
// The browser profile of a computer: the Host Computer keeps the desktop's own profile, every other computer has a profile of its own
export function profile_of(compute: string): string | undefined {
    if (compute === "host-computer" || compute.startsWith("host-computer:")) return undefined
    if (compute === "personal-server" || compute.startsWith("server-")) return undefined
    const name = (compute === "vfs" ? "shared" : compute).toLowerCase().replace(/[^a-z0-9_-]/g, "_").replace(/^[^a-z0-9]+/, "").slice(0, 64)
    return name || "computer"
}
export function set_views_ready(value: boolean): void { ready = value }

export function views_client(): Views_Client {
    if (client) return client
    client = new Views_Client(message => window.postMessage({ channel: "jazu-host", direction: "to_host", message }, location.origin))
    window.addEventListener("message", event => {
        if (event.source !== window || event.origin !== location.origin || event.data?.channel !== "jazu-host" || event.data.direction !== "to_page") return
        const reply = event.data.message
        if (typeof reply?.type === "string" && reply.type.startsWith("view_") && typeof reply.id === "number") client?.handle(reply)
    })
    return client
}
