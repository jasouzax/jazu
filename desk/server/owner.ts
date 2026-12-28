import { Node_Network } from "./network.ts"
import { register_compute } from "../menu/computes.ts"
import { Server_Computes } from "./owner/computes.ts"
/*
 * The signed-in owner's route-independent node network and remote Computes.
 *
 * Entities
 *   owner_link      the open Server_Link while the owner's desk is shown (null otherwise); terminals, scripts and site windows use it
 *   on_owner_link   subscribe to the link appearing and disappearing
 *   init_server_owner  starts and stops the owner mode as pages come and go
 * Scope
 *   Only when GET /api/_/server grants compute access or legacy owner authority. Site navigation retains the same network;
 *   sign-out closes it and removes private server roots. Files remain pinned to their selected node.
 * Limits
 *   One socket per tab. While the agent is away the root keeps the Pi's tree and operations fail with a readable error until it returns.
 */
import { filesystem_initialized, load_children, fs_root, redraw, remote_root_active } from "../fs/opfs.ts"
import type { dir_handle } from "../fs/opfs.ts"
import { load_status, note_snapshot, server } from "./desk.ts"
import { Server_Link, default_socket_url } from "./link.ts"
import { remote_directory } from "./fs.ts"
import { Window_Store } from "./windows.ts"
import { mount_sessions } from "./sessions.ts"
import { sync_host_computer, forget_host_computer } from "../host/computer.ts"
import type { Desktop_Info, Desktop_Request, Host_Drive } from "../../shared/host/desktop.ts"

// The Chromium windows of the Pi (scripts' windows and standalone sites), filled while the owner's link is up
export const owner_windows = new Window_Store()
let link: Server_Link | null = null
let network: Node_Network | null = null
const page_tab = crypto.randomUUID().replaceAll("-", "")
export function owner_network(): Node_Network | null { return network }
let restore: (() => void) | null = null
let server_computes: Server_Computes | null = null
let starting = false
let release_sessions: (() => void) | null = null
const listeners = new Set<(link: Server_Link | null) => void>()

export function owner_link(): Server_Link | null { return link }
export function hosted_computer(): boolean { return server.status?.local_host === true && !/\bElectron\//.test(navigator.userAgent) }
let hosted = false

export function on_owner_link(listener: (link: Server_Link | null) => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

function announce(): void { for (const listener of [...listeners]) listener(link) }

async function on_link_state(current: Server_Link): Promise<void> {
    if (current !== link || !current.connected || !current.online) return
    const control=server.status?.compute_access!==true||current.servers.find(node=>node.id===current.node)?.access==="control"
    if (!restore) {
        if (!hosted_computer()&&server.status?.compute_access!==true) server_computes?.legacy(network?.root(remote_directory(current, "/") as dir_handle) ?? remote_directory(current, "/") as dir_handle)
        const registered = server_computes
        restore = () => registered?.close()
        if (current !== link) { await restore?.(); restore = null; return }
        if(control){current.send({ t: "fastfetch" });current.send({ t: "auto_state" })}
        announce()
        return
    }
    // the agent came back: its windows again, then the root
    if(control)current.send({ t: "auto_state" })
    const root = fs_root()
    if (root && remote_root_active()) { await load_children(root); redraw() }
}

async function start_owner(): Promise<void> {
    if (link || starting) return
    starting = true
    try {
        await filesystem_initialized()
        const url = new URL(default_socket_url()); url.searchParams.set("tab", page_tab)
        network = new Node_Network({ url: url.href })
        const active_network = network
        server_computes = new Server_Computes((id, name, handle, sessions, readonly) => register_compute(id, name, handle, "server", sessions,{writable:!readonly}), (id,readonly) => active_network.root(remote_directory({ read_only:readonly, fs: async (request, timeout) => (await active_network.connect(id)).fs(request, timeout) }, "/") as dir_handle))
        const current = new Server_Link({ url: url.href })
        link = current
        current.on("host_info", message => {
            if (current !== link || !hosted_computer()) return
            const info = message.info as Desktop_Info
            if (!info || typeof info.home !== "string" || !["directory", "computer"].includes(info.layout || "")) return
            hosted = true
            void sync_host_computer({ ...info, views: false }, async <T>(request: Desktop_Request): Promise<T> => {
                if (request.op === "fs") return await current.fs(request.request) as T
                if (request.op === "drives") {
                    const result = await current.fs({ op: "list", path: "/" })
                    return (result.op === "list" ? result.entries.filter(entry => /^[A-Z]:$/.test(entry.name)).map(entry => ({ name: entry.name, path: entry.name + "\\" } satisfies Host_Drive)) : []) as T
                }
                throw new Error("This host operation requires the native desktop")
            }).catch(console.error)
        })
        release_sessions = mount_sessions(current, owner_windows)
        server.live_refresh = () => { current.send({ t: "fastfetch" }) }
        let server_revision = 0
        current.on("servers", () => {
            const active = network
            const revision = ++server_revision, nodes = current.servers.map(node => ({ ...node }))
            void active?.update(nodes).catch(() => {}).then(async () => {
                if (active !== network || current !== link || revision !== server_revision) return
                server_computes?.update(hosted_computer() ? nodes.filter(node => node.id !== "personal") : nodes)
                void on_link_state(current)
                const root = fs_root(); if (root && remote_root_active()) { await load_children(root); redraw() }
            }).catch(() => {})
        })
        current.on("fastfetch", message => note_snapshot(String(message.text ?? ""), Number(message.taken_at) || Date.now()))
        for (const type of ["windows", "window_added", "window_updated", "window_removed"]) current.on(type, message => owner_windows.apply(message))
        current.on("disconnected", () => owner_windows.clear())
        current.on_state(() => { void on_link_state(current) })
        announce(); current.open()
    } finally { starting = false }
}

export async function stop_owner(): Promise<void> {
    if (hosted) { forget_host_computer(); hosted = false }
    release_sessions?.(); release_sessions = null
    const current = link
    link = null
    server.live_refresh = null
    current?.close()
    network?.close(); network = null
    owner_windows.clear()
    const undo = restore
    restore = null
    const registered = server_computes; server_computes = null
    await undo?.()
    registered?.close()
    if (current) announce()
}

async function sync_owner(force = false): Promise<void> {
    if (!document.querySelector(".desk[data-runtime]")) { await stop_owner(); return }
    await load_status(force)
    if (!document.querySelector(".desk[data-runtime]")) { await stop_owner(); return }
    if (server.status?.compute_access ?? server.mode === "owner") await start_owner()
    else await stop_owner()
}

export function init_server_owner(): void {
    document.addEventListener("jazu:auth", () => { void sync_owner(true) })
    document.addEventListener("jazu:fs:init", () => { void sync_owner() })
    document.addEventListener("jazu:page", () => { if (!document.querySelector(".desk[data-runtime]")) void stop_owner() }, { capture: true })
    window.addEventListener("pagehide", () => { link?.close() })
}
