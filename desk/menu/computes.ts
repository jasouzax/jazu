import { profile_of, views_client, views_ready } from "../host/views.ts"
import { saved_computes, save_compute, forget_compute, computer_directory, computer_overlay_storage, delete_computer_files, type Saved_Compute } from "./computes/store.ts"
import { overlay_directory } from "../fs/overlay.ts"
import { restore_each } from "./computes/restore.ts"
import { get_auth, account_key } from "../work/sign.ts"
import { virtual_network, load_network, save_network, validate_router, normalize_hostname, can_hold_address, type Router } from "./computes/network.ts"
import { account_identity, account_folder, set_account_home } from "../fs/account.ts"
import { outlined_field } from "./outlined.ts"
import { kernel, kill } from "../kernel/process.ts"
import { drive_directory } from "../fs/drive.ts"
import { google_sign_in } from "../work/sign.ts"
/** Computers share router topology and explicitly mounted filesystems; selection only changes the Files view. */
import { state, text } from "../index.ts"
import { filesystem_initialized, fs_root, select_filesystem, filesystem_node, load_children, redraw, dragged_entries, perform_folder_action, type fs_node, type dir_handle } from "../fs/opfs.ts"
import { memory_directory, type memory_handle } from "../fs/memory.ts"
import { connected_directory, mount_overlay, mount_path, default_mount_point } from "./computes/mounts.ts"
import { settings_item } from "./fields.ts"
import { option_button, option_group, mount_options } from "./options.ts"

type Compute = { id: string, name: string, kind: "wasm" | "filesystem" | "server", root: fs_node, removable: boolean, sessions?: boolean, parent?: string, home?: string, real?: boolean, detail?: string, saved?: Saved_Compute, connect?: () => Promise<dir_handle>, connection?: dir_handle, base_root?: memory_handle }
const computes = new Map<string, Compute>()
let restored: Promise<void> | null = null
let initialized: Promise<void> = Promise.resolve()
export function computes_initialized(): Promise<void> { return initialized }
let selected = "vfs", picked = "vfs", changed = () => {}, serial: Promise<void> = Promise.resolve()
async function restore_computes(): Promise<void> {
    await restore_each(await saved_computes(), restore_saved, (message, error) => console.error(message, error))
    network()
}
async function restore_saved(saved: Saved_Compute): Promise<void> {
    if (computes.has(saved.id)) return
    if (saved.kind === "wasm") {
        if (saved.parent) {
            const root = await child_root(saved)
            computes.set(saved.id, { id: saved.id, name: saved.name, kind: "wasm", root: filesystem_node(root), removable: true, parent: saved.parent, saved })
            return
        }
        const handle = await computer_directory(saved.id, saved.name)
        const bin = computes.get("vfs")?.root.children?.find(node => node.name === "bin")?.handle as dir_handle | undefined
        if (bin) handle.mount("bin", bin)
        computes.set(saved.id, { id: saved.id, name: saved.name, kind: "wasm", root: filesystem_node(handle), removable: true, saved })
    } else {
        // Older records with no mount field used /mnt; keep those existing attachments stable.
        saved.mount_point ||= "/mnt"
        const compute: Compute = { id: saved.id, name: saved.name, kind: "filesystem", root: filesystem_node(memory_directory(saved.name)), removable: true, saved, connection: saved.handle }
        compute.root = filesystem_node(filesystem_view(compute))
        if (saved.kind === "drive") compute.connect = async () => {
            if ((await get_auth()).user?.email !== saved.email) throw new Error(`Sign in as ${saved.email} to reconnect this Drive folder`)
            return drive_directory(saved.folder!)
        }
        computes.set(saved.id, compute)
    }
}
async function child_root(saved: Saved_Compute): Promise<dir_handle> {
    const storage = await computer_overlay_storage(saved.id)
    return overlay_directory(saved.name, async () => {
        const parent = computes.get(saved.parent!)
        if (!parent) throw new Error("Connect the parent computer to use this child")
        return child_bases.get(saved.id) || parent.root.handle as dir_handle || node_directory(parent.root)
    }, storage.data, storage.metadata)
}
// The Shared Computer has a markup root whose individual children own their handles.
function node_directory(node: fs_node): dir_handle {
    const root = memory_directory(node.name)
    for (const child of node.children || []) if (child.handle) root.mount(child.name, child.handle as dir_handle)
    else if (child.kind === "dir") root.mount(child.name, node_directory(child))
    return root
}
export function compute_parent(id: string): string | undefined { return computes.get(id)?.parent }
export function computer_ancestor(id: string): string {
    const seen = new Set<string>()
    while (computes.get(id)?.parent && !seen.has(id)) { seen.add(id); id = computes.get(id)!.parent! }
    return id
}
export function selected_compute(): string { return selected }
// Select a computer that appears after the menu started (the Host Computer), unless this tab already chose another one
let preferred = "", menu_ready = false
export async function prefer_compute(id: string): Promise<void> {
    let stored: string | null = null; try { stored = sessionStorage.getItem("jazu:compute") } catch {}
    if (stored && stored !== id) return
    preferred = id
    await initialized
    if (menu_ready && computes.has(id) && selected !== id) await select_compute(id).catch(() => {})
}
// A deleted computer takes its browser profile (logins, cookies, storage) with it
function forget_browser_data(id: string): void {
    const profile = profile_of(id)
    if (profile && views_ready()) views_client().forget(profile)
}
export function has_compute(id: string): boolean { return computes.has(id) }
/** Capture a computer's filesystem for work that outlives the current Files selection. */
export function compute_filesystem(id: string): fs_node | undefined { return computes.get(id)?.root }
// A real machine answers for itself: the virtual router neither addresses it nor switches its internet off
export function compute_is_real(id: string): boolean { return !!computes.get(id)?.real }
export function selected_hostname(): string {
    try {
        const stored = localStorage.getItem(`jazu:hostname:${selected}`)
        if (stored) return stored
    } catch {}
    return normalize_hostname(selected, computes.get(selected)?.name)
}
export function active_compute(): { id: string, kind: string, sessions: boolean } {
    if (picked.startsWith("router:")) return { id: picked, kind: "router", sessions: false }
    const compute = computes.get(selected)
    return { id: selected, kind: compute?.kind || "wasm", sessions: compute?.kind === "server" && compute.sessions !== false }
}
export function selected_computer(): boolean { return computes.get(selected)?.kind !== "filesystem" }
function publish_computes(): void {
    if (typeof window === "undefined") return
    ;(window as unknown as { jazu_computes_snapshot?: { selected: string, list: { id: string, name: string, kind: string }[] } }).jazu_computes_snapshot = {
        selected,
        list: [...computes.values()].map(c => ({ id: c.id, name: c.name, kind: c.kind })),
    }
}
// `parent` lists a filesystem under a computer (the drives of the Host Computer); `home` is the directory opened when it is selected
export function register_compute(id: string, name: string, handle: dir_handle, kind: "server" | "filesystem" = "server", sessions = true, options: { parent?: string, home?: string, real?: boolean, detail?: string, writable?:boolean } = {}): () => void {
    const compute: Compute = { id, name, kind, root: filesystem_node(handle,options.writable??true), removable: kind !== "server" && !options.parent, sessions, parent: options.parent, home: options.home, real: options.real, detail: options.detail }
    computes.set(id, compute); network(); publish_computes(); changed()
    return () => {
        computes.delete(id); network(); publish_computes()
        if (selected === id) void select_compute("vfs")
        changed()
    }
}
function network(): void {
    load_network()
    let updated = false
    // A real machine (the Host Computer) and a child computer are not clients of the virtual LAN: drop a stale address saved by an earlier session
    for (const compute of computes.values()) if (!can_hold_address(compute) && virtual_network.clients[compute.id]) { delete virtual_network.clients[compute.id]; updated = true }
    for (const compute of computes.values()) if (can_hold_address(compute) && !virtual_network.clients[compute.id]) {
        try { virtual_network.connect(compute.id, virtual_network.routers[0].id); updated = true } catch { /* Full subnet: keep the computer available for manual connection. */ }
    }
    if (updated) save_network()
}
export async function select_compute(id: string): Promise<void> {
    const entry = computes.get(id), handle = entry?.root.handle as dir_handle | undefined
    // Permission acquisition begins during the user's click, before queued I/O.
    const permission = entry?.saved?.kind === "folder" && entry.connection?.requestPermission ? entry.connection.requestPermission({ mode: "readwrite" }) : Promise.resolve("granted")
    serial = serial.catch(() => {}).then(async () => {
        const compute = computes.get(id)
        if (!compute) return
        if (await permission !== "granted") throw new Error(text("compute_folder_permission"))
        if (compute.connect) { compute.connection = await compute.connect(); compute.connect = undefined; network(); await sync_mounts() }
        if (compute.saved?.parent) compute.home = computes.get(computer_ancestor(id))?.home
        await select_filesystem(compute.root, id === "vfs", compute.home)
        selected = picked = id; try { sessionStorage.setItem("jazu:compute", id) } catch {}
        if (compute.home) state.desk?.setAttribute("data-cwd", compute.home); else state.desk?.removeAttribute("data-cwd")
        publish_computes()
        state.desk?.setAttribute("data-compute", id); changed(); document.dispatchEvent(new Event("jazu:compute-selected"))
    })
    return serial
}

function filesystem_view(compute: Compute): dir_handle {
    return connected_directory(compute.name, async () => {
        if (!compute?.connection) throw new DOMException(text("compute_connect_first"), "NotAllowedError")
        if (compute.saved?.kind === "drive") { const email = (await get_auth()).user?.email; if (!email || email !== compute.saved.email) throw new DOMException(text("compute_drive_signin"), "NotAllowedError") }
        return compute.connection
    })
}
const device_folders = new Map<string, dir_handle>()
const child_bases = new Map<string, dir_handle>()
export async function mount_device_folder(handle: dir_handle): Promise<void> {
    await initialized
    const computer = computes.get(selected)?.kind === "wasm" ? computes.get(selected)! : computes.get("vfs")
    if (!computer) throw new Error(text("compute_no_virtual"))
    device_folders.set(computer.id, handle)
    await sync_mounts(); await select_compute(computer.id); changed()
}
const mounted_tops = new Map<string, Set<string>>(), originals = new Map<string, Map<string, dir_handle>>()
async function sync_mounts(): Promise<void> {
    for (const computer of computes.values()) {
        if (computer.saved?.parent) {
            const parent = computes.get(computer.saved.parent)
            if (!parent) continue
            const resources = [...computes.values()].filter(fs => fs.kind === "filesystem" && fs.saved?.computers?.includes(computer.id))
            const paths = resources.map(fs => [mount_path(fs.saved!.mount_point || default_mount_point(fs.name)).slice(1), fs.root.handle as dir_handle] as const)
            const temporary = device_folders.get(computer.id)
            if (temporary) paths.push(["tmp", temporary])
            const root_mount = paths.find(([path]) => !path)
            child_bases.set(computer.id, mount_overlay("/", async () => root_mount?.[1] || parent.root.handle as dir_handle || node_directory(parent.root), new Map(paths.filter(([path]) => path))))
            computer.root.children = null
            if (selected === computer.id) { await load_children(computer.root); redraw() }
            continue
        }
        const root = computer.base_root || computer.root.handle as memory_handle | null
        if (computer.kind !== "wasm" || !root?.mount) continue
        computer.base_root = root
        const resources = [...computes.values()].filter(fs => fs.kind === "filesystem" && fs.saved?.computers?.includes(computer.id))
        const paths = resources.map(fs => [mount_path(fs.saved?.mount_point || default_mount_point(fs.name)).slice(1), fs.root.handle as dir_handle] as const)
        const temporary = device_folders.get(computer.id)
        if (temporary) paths.push(["tmp", temporary])
        const root_mount = paths.find(([path]) => path === "")
        const tops = new Set(paths.filter(([path]) => path).map(([path]) => path.split("/")[0])), previous = mounted_tops.get(computer.id) || new Set<string>()
        const bases = originals.get(computer.id) || new Map<string, dir_handle>(); originals.set(computer.id, bases)
        for (const top of new Set([...previous, ...tops])) {
            if (!bases.has(top)) {
                try { bases.set(top, await ((root.native_handle as dir_handle | undefined) || root).getDirectoryHandle(top)) }
                catch { bases.set(top, memory_directory(top)) }
            }
            const base = bases.get(top)!
            if (!tops.has(top)) { root.mount(top, base); continue }
            const direct = paths.find(([path]) => path === top)
            const nested = new Map(paths.filter(([path]) => path.startsWith(top + "/")).map(([path, handle]) => [path.slice(top.length + 1), handle]))
            root.mount(top, direct && !nested.size ? direct[1] : mount_overlay(top, async () => direct?.[1] || base, nested, !!(direct?.[1] || base).volatile))
        }
        mounted_tops.set(computer.id, tops)
        const nested_mounts = new Map(paths.filter(([path]) => path))
        computer.root.handle = root_mount ? mount_overlay("/", async () => root_mount[1], nested_mounts, !!root_mount[1].volatile) : root
        computer.root.children = null
        if (selected === computer.id) { await load_children(computer.root); redraw() }
    }
}
export function init_computes_menu(desk: HTMLElement): () => void {
    const side = desk.querySelector<HTMLElement>(".desk_side"), tabs = side?.querySelector(".desk_side_tabs_ul")
    if (!side || !tabs) return () => {}
    const abort = new AbortController(), signal = abort.signal
    const tab = document.createElement("li"), toggle = document.createElement("details"), summary = document.createElement("summary"), icon = document.createElement("span")
    toggle.className = "desk_side_tabs_drop"; toggle.name = "desk_side_tab"; toggle.dataset.path = "desk:computes"
    icon.className = "desk_menu_tab_icon"; icon.textContent = state.data?.icons?.compute || ""; icon.setAttribute("aria-hidden", "true"); summary.append(icon, text("site_computes")); toggle.append(summary); tab.append(toggle); tabs.append(tab)
    const panel = document.createElement("div"), entries = document.createElement("div"), map = document.createElement("div")
    panel.className = "desk_side_page desk_computes_menu"; panel.dataset.path = "desk:computes"; panel.hidden = true; panel.setAttribute("role", "feed")
    map.className = "desk_map"; map.setAttribute("data-map-auto", ""); panel.append(map, entries); side.append(panel)
    if (desk.dataset.network === "true" && !desk.hasAttribute("data-site-desk")) { toggle.open = true; desk.setAttribute("data-map-initial", "") }
    const bar = document.createElement("div"), row = document.createElement("div"), notice = document.createElement("p")
    row.className = "desk_files_buttons"; notice.setAttribute("role", "status")
    const report = (error: unknown) => { notice.textContent = error instanceof Error ? error.message : String(error) }
    let renaming = "", drawing = new AbortController()
    const disclosures = new Map<string, boolean>()
    const persist = async (compute: Compute) => { if (compute.saved) { compute.saved.name = compute.name; await save_compute(compute.saved) } else if (compute.id === "vfs") localStorage.setItem("jazu:computer-name", compute.name) }
    const next_name = (kind: string) => { let n = 1; while ([...computes.values()].some(c => c.name === `${kind} ${n}`)) n++; return `${kind} ${n}` }
    const create = option_button(text("compute_create"), "compute", () => {
        void (async () => {
            await restored
            const candidate = computes.get(picked), parent = candidate?.kind !== "filesystem" ? candidate : undefined
            const name = next_name(text("compute_computer")), id = crypto.randomUUID()
            const saved: Saved_Compute = { id, name, kind: "wasm", order: computes.size, ...(parent ? { parent: parent.id } : {}) }
            const handle = parent ? await child_root(saved) : await computer_directory(id, name, true)
            if (!parent) {
                const bin = computes.get("vfs")?.root.children?.find(node => node.name === "bin")?.handle as dir_handle | undefined
                if (bin) (handle as memory_handle).mount("bin", bin)
            }
            await save_compute(saved); computes.set(id, { id, name, kind: "wasm", root: filesystem_node(handle), removable: true, saved, parent: parent?.id, home: parent?.home })
            if (parent && views_ready() && computer_ancestor(id) === "host-computer") views_client().fork(profile_of(id)!, profile_of(parent.id) ?? "host-computer")
            const parent_router = virtual_network.routers.find(router => `router:${router.id}` === picked)
            if (parent_router && !parent) { virtual_network.connect(id, parent_router.id); save_network() }
            renaming = id; network(); await select_compute(id)
        })().catch(report)
    })
    const filesystem = option_button(text("compute_filesystem"), "disk", () => {
        void (async () => {
            const parent = computes.get(picked)
            const id = crypto.randomUUID(), name = next_name(text("compute_filesystem")), saved: Saved_Compute = { id, name, kind: "filesystem", order: computes.size, mount_point: default_mount_point(name), mount_auto: true, computers: parent?.kind === "wasm" ? [parent.id] : [] }
            const compute: Compute = { id, name, kind: "filesystem", root: filesystem_node(memory_directory(name)), removable: true, saved }
            compute.root = filesystem_node(filesystem_view(compute)); await save_compute(saved); computes.set(id, compute); picked = renaming = id; draw()
        })().catch(report)
    })
    const rename = option_button(text("files_rename"), "rename", () => { renaming = picked; draw() })
    const remove = option_button(text("files_delete"), "delete", () => {
        void (async () => {
            const router = virtual_network.routers.find(router => `router:${router.id}` === picked)
            if (router) {
                const fallback = virtual_network.routers.find(other => other !== router)
                if (!fallback || !confirm(text("compute_delete_confirm").replace("{name}", router.name))) return
                for (const [id, client] of Object.entries(virtual_network.clients)) if (client.router === router.id) virtual_network.connect(id, fallback.id)
                virtual_network.routers = virtual_network.routers.filter(other => other !== router); save_network(); picked = selected; network(); draw(); return
            }
            const compute = computes.get(picked)
            if (!compute?.removable || !confirm(text(compute.kind === "wasm" ? "compute_delete_files_confirm" : "compute_delete_confirm").replace("{name}", compute.name))) return
            if ([...computes.values()].some(child => child.saved?.parent === compute.id)) throw new Error(text("compute_delete_children"))
            if (selected === compute.id) await select_compute("vfs")
            compute.connection = undefined
            if (compute.kind === "wasm") { for (const proc of kernel.table.values()) if (proc.filesystem?.scope === compute.root) kill(proc.pid, 129); await delete_computer_files(compute.id) }
            for (const fs of computes.values()) if (fs.saved?.computers?.includes(compute.id)) { fs.saved.computers = fs.saved.computers.filter(id => id !== compute.id); await persist(fs) }
            await forget_compute(compute.id); forget_browser_data(compute.id); computes.delete(compute.id); child_bases.delete(compute.id); device_folders.delete(compute.id); delete virtual_network.clients[compute.id]; save_network(); picked = selected; network(); await sync_mounts(); draw()
        })().catch(report)
    })
    create.dataset.computeAction = "create"; filesystem.dataset.computeAction = "filesystem"; remove.dataset.computeAction = "delete"
    const router_button = option_button(text("compute_router"), "compute", () => {
        if (virtual_network.routers.length >= 64) return report(new Error(text("compute_router_limit")))
        let n = 1; while (virtual_network.routers.some(router => router.name === `${text("compute_router")} ${n}`)) n++
        const id = crypto.randomUUID(); virtual_network.routers.push({ id, name: `${text("compute_router")} ${n}`, internet: true, gateway: `192.168.${n}.1`, mask: "255.255.255.0" })
        picked = renaming = `router:${id}`; save_network(); draw()
    })
    const personal_drive = option_button(text("compute_personal_home"), "disk", () => {
        void (async () => {
            const compute = computes.get(picked), saved = compute?.saved
            if (saved?.kind !== "drive" || !compute?.connection || !saved.folder) throw new Error(text("compute_choose_drive"))
            await set_account_home(saved.folder); notice.textContent = text("compute_home_connected"); draw()
        })().catch(report)
    })
    const personal_browser = option_button(text("compute_browser_home"), "home", () => {
        void set_account_home(null).then(() => { notice.textContent = text("compute_home_disconnected"); draw() }).catch(report)
    })
    const personal = option_group(text("compute_home"), personal_drive, personal_browser)
    personal.hidden = true
    let home_revision = 0
    async function home_controls(): Promise<void> {
        const revision = ++home_revision
        personal_drive.disabled = personal_browser.disabled = true
        // The filesystem owner finishes account mounting before these private controls appear.
        await filesystem_initialized()
        if (signal.aborted || revision !== home_revision) return
        if (!account_identity().email) { personal.hidden = true; return }
        const auth = await get_auth()
        if (signal.aborted || revision !== home_revision) return
        personal.hidden = !auth.user
        const compute = computes.get(picked), saved = compute?.saved
        personal_drive.disabled = !auth.user || !!auth.user.account || saved?.kind !== "drive" || !compute?.connection || saved.email?.toLowerCase() !== auth.user.email.toLowerCase()
        personal_browser.disabled = !auth.user || !account_folder(account_key(auth))
    }
    row.append(option_group(text("compute_new"), create, filesystem, router_button), option_group(text("mode_edit"), rename, remove), personal); bar.append(row, notice)
    const release = mount_options(panel, bar)
    function rename_input(head: HTMLElement, id: string, name: string, save: (name: string) => Promise<void>): void {
        if (renaming !== id) return
        const input = document.createElement("input"); input.className = "desk_item_rename"; input.value = name; input.maxLength = 80; input.setAttribute("aria-label", text("files_name"))
        head.querySelector(".desk_side_item_name")!.replaceChildren(input)
        let done = false
        const finish = (cancel = false) => { if (done) return; done = true; renaming = ""; const value = input.value.trim(); void (cancel || !value ? Promise.resolve() : save(value)).then(draw).catch(report) }
        input.addEventListener("click", event => event.stopPropagation()); input.addEventListener("keydown", event => { event.stopPropagation(); if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); finish(event.key === "Escape") } }, { signal: drawing.signal }); input.addEventListener("blur", () => finish(), { signal: drawing.signal })
        queueMicrotask(() => { if (input.isConnected) { input.focus(); input.select() } })
    }
    async function attach(fs: Compute, computer: Compute, grouping: "computers" | "filesystem"): Promise<void> {
        if (!fs.saved || computer.kind !== "wasm") throw new Error(text("compute_virtual_mount"))
        const point = mount_path(fs.saved.mount_point || default_mount_point(fs.name))
        if ([...computes.values()].some(other => other !== fs && other.saved?.computers?.includes(computer.id) && mount_path(other.saved.mount_point || default_mount_point(other.name)) === point)) throw new Error(text("compute_mount_conflict").replace("{path}", point))
        fs.saved.computers = [...new Set([...(fs.saved.computers || []), computer.id])]; fs.saved.grouping = grouping; await persist(fs)
        if (point === "/" || point === "/tmp") device_folders.delete(computer.id)
        await sync_mounts(); draw()
    }
    function drop_target(head: HTMLElement, compute: Compute): void {
        head.draggable = true
        head.addEventListener("dragstart", event => { event.dataTransfer?.setData("application/x-jazu-compute", compute.id) }, { signal: drawing.signal })
        head.addEventListener("dragover", event => { if (dragged_entries().length || event.dataTransfer?.types.includes("application/x-jazu-compute")) event.preventDefault() }, { signal: drawing.signal })
        head.addEventListener("drop", event => {
            const moved = computes.get(event.dataTransfer?.getData("application/x-jazu-compute") || "")
            event.preventDefault(); event.stopPropagation()
            if (moved && moved !== compute) {
                if (moved.kind === "filesystem" && compute.kind === "wasm") void attach(moved, compute, "filesystem").catch(report)
                else if (compute.kind === "filesystem" && moved.kind === "wasm") void attach(compute, moved, "computers").catch(report)
                return
            }
            const sources = dragged_entries(); if (!sources.length) return
            void (async () => { const root = compute.root; if (root.children === null) await load_children(root); const target = root.children?.find(node => node.name === "tmp") || root; await perform_folder_action("copy", target, sources); await perform_folder_action("paste", target); notice.textContent = text("compute_copied").replace("{name}", compute.name) })().catch(report)
        }, { signal: drawing.signal })
    }
    function filesystem_body(compute: Compute, body: HTMLElement): void {
        const saved = compute.saved!, mount = document.createElement("input"), connections = document.createElement("div")
        mount.value = saved.mount_point || default_mount_point(compute.name); mount.setAttribute("aria-label", text("compute_mount_point"))
        const mount_field = outlined_field(text("compute_mount_point"), mount), home = option_button(text("mount_home"), "home")
        home.className = "desk_mount_home"; home.setAttribute("aria-label", text("mount_home")); home.querySelector("span:last-child")?.remove()
        const home_state = () => home.setAttribute("aria-pressed", String(mount.value === account_identity().home))
        home_state(); mount_field.querySelector(".desk_outlined_control")!.append(home); body.append(mount_field, connections)
        const apply_mount = async () => {
            const point = mount_path(mount.value)
            if ([...computes.values()].some(other => other !== compute && other.saved?.computers?.some(id => saved.computers?.includes(id)) && (other.saved.mount_point || default_mount_point(other.name)) === point)) throw new Error(text("compute_mount_used"))
            saved.mount_point = mount.value = point; saved.mount_auto = false; home_state(); await persist(compute)
            if (point === "/" || point === "/tmp") for (const id of saved.computers || []) device_folders.delete(id)
            await sync_mounts()
        }
        mount.addEventListener("input", home_state, { signal: drawing.signal })
        mount.addEventListener("change", () => { void apply_mount().catch(report) }, { signal: drawing.signal })
        mount.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); mount.blur() } }, { signal: drawing.signal })
        home.addEventListener("click", () => { mount.value = account_identity().home; home_state(); void apply_mount().catch(report) }, { signal: drawing.signal })
        const connect = async (handle: dir_handle, folder?: string) => {
            if (signal.aborted) return
            const email = folder ? (await get_auth()).user?.email : undefined
            if (folder && !email) throw new Error(text("compute_drive_connect_signin"))
            compute.connection = handle; saved.kind = folder ? "drive" : "folder"; saved.handle = folder ? undefined : handle.native_handle || handle; saved.folder = folder; saved.email = email; compute.connect = undefined
            await persist(compute); await sync_mounts(); draw()
        }
        connections.className = "compute_connection"
        if (compute.connection) {
            const status = document.createElement("span"); status.textContent = text("compute_connected").replace("{name}", compute.connection.name)
            connections.append(status, option_button(text("compute_disconnect"), "delete", () => { void (async () => { compute.connection = undefined; saved.kind = "filesystem"; delete saved.handle; delete saved.folder; delete saved.email; await persist(compute); await sync_mounts(); draw() })().catch(report) }))
        } else {
            connections.append(option_button(text("compute_connect_folder"), "folder_new", () => {
                const picker = (window as unknown as { showDirectoryPicker?: (options: { mode: string }) => Promise<dir_handle> }).showDirectoryPicker
                if (!picker) return report(new Error(text("compute_folder_unavailable")))
                void picker.call(window, { mode: "readwrite" }).then(handle => connect(handle)).catch(error => { if (error.name !== "AbortError") report(error) })
            }))
            const drive = document.createElement("details"), title = document.createElement("summary"), url = document.createElement("input"), button = document.createElement("button")
            title.append(...option_button(text("compute_connect_google"), "disk").childNodes); url.setAttribute("aria-label", text("compute_drive_url")); url.placeholder = text("compute_drive_placeholder"); button.type = "button"; button.textContent = text("compute_connect_drive")
            drive.append(title, url, button); connections.append(drive)
            button.addEventListener("click", () => { const id = /\/folders\/([a-zA-Z0-9_-]+)/.exec(url.value)?.[1] || url.value.trim(); void drive_directory(id).then(handle => connect(handle, id)).catch(error => { if (error.message === "drive_consent_required") { google_sign_in(true, true); report(new Error(text("compute_drive_consent"))) } else report(error) }) }, { signal: drawing.signal })
        }
        for (const id of saved.computers || []) {
            const row = document.createElement("div"); row.className = "compute_connection"
            const unmount = option_button(text("native_tray_unmount"), "delete", () => { saved.computers = saved.computers!.filter(member => member !== id); void persist(compute).then(sync_mounts).then(draw).catch(report) })
            unmount.title = text("compute_unmount_from").replace("{name}", computes.get(id)?.name || id)
            row.append(unmount); body.append(row)
        }
    }
    // Disclosure changes expose settings; activating a row selects its resource independently.
    function bind_item_keys(head: HTMLElement, id: string, activate: () => void): void {
        const box = head.parentElement as HTMLDetailsElement
        disclosures.set(id, box.open)
        box.addEventListener("toggle", () => { disclosures.set(id, box.open) }, { signal: drawing.signal })
        head.addEventListener("keydown", event => {
            if (event.target !== head || event.key !== "Enter" || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
            event.preventDefault(); picked = id; disclosures.set(id, true); draw(); activate()
        }, { signal: drawing.signal })
    }
    function compute_entry(compute: Compute, seen = new Set<string>()): HTMLElement {
        const item = settings_item(compute.name, compute.kind === "filesystem" ? "disk" : "compute", renaming === compute.id || (disclosures.get(compute.id) ?? picked === compute.id)), head = item.article.querySelector<HTMLElement>("summary")!
        item.article.dataset.computeId = compute.id; head.toggleAttribute("data-selected", picked === compute.id); head.toggleAttribute("data-focused", picked === compute.id); head.toggleAttribute("data-active", selected === compute.id)
        rename_input(head, compute.id, compute.name, async name => {
            if (compute.kind === "filesystem" && compute.saved?.mount_auto) {
                const point = default_mount_point(name)
                if ([...computes.values()].some(other => other !== compute && other.saved?.computers?.some(id => compute.saved!.computers?.includes(id)) && mount_path(other.saved.mount_point || default_mount_point(other.name)) === point)) throw new Error(text("compute_mount_used"))
                compute.saved.mount_point = point
            }
            compute.name = name; await persist(compute); if (compute.kind === "filesystem") await sync_mounts()
        }); drop_target(head, compute)
        const activate = () => { if (compute.kind !== "filesystem" || compute.connection || compute.connect || compute.parent) void select_compute(compute.id).catch(report) }
        bind_item_keys(head, compute.id, activate)
        head.addEventListener("click", event => { if ((event.target as Element).closest("input")) return; event.preventDefault(); const focused = picked === compute.id; picked = focused ? "" : compute.id; disclosures.set(compute.id, !focused); draw(); if (!focused) activate() }, { signal: drawing.signal })
        if (compute.kind === "filesystem" && compute.saved) filesystem_body(compute, item.body)
        else if (compute.kind === "filesystem") { const info = document.createElement("p"); info.textContent = text("compute_connected_filesystem"); item.body.append(info) }
        else {
            if (compute.saved?.parent) {
                const info = document.createElement("p"); info.className = "desk_side_item_info"
                info.textContent = text("compute_parent_overlay").replace("{name}", computes.get(compute.saved.parent)?.name || compute.saved.parent)
                item.body.append(info)
            }
            if (compute.real || compute.parent) { const info = document.createElement("p"); info.className = "desk_side_item_info"; info.textContent = compute.real ? compute.detail || text("compute_real_machine") : text("compute_parent_network"); item.body.append(info) }
            else {
                const client = virtual_network.clients[compute.id], info = document.createElement("p"); info.className = "desk_side_item_info"; info.textContent = client?.ip || text("compute_disconnected"); item.body.append(info)
                const form = document.createElement("form"), ip = document.createElement("input")
                ip.setAttribute("aria-label", text("compute_ip_address")); ip.value = client?.ip || ""; form.append(outlined_field(text("compute_ip_address"), ip)); item.body.append(form)
                form.addEventListener("submit", event => { event.preventDefault(); ip.blur() }, { signal: drawing.signal })
                ip.addEventListener("change", () => { try { virtual_network.connect(compute.id, client?.router || virtual_network.routers[0].id, ip.value || undefined); save_network(); network(); draw() } catch (error) { ip.setAttribute("aria-invalid", "true"); report(error) } }, { signal: drawing.signal })
            }
            for (const fs of computes.values()) if (fs.parent === compute.id && !seen.has(fs.id)) { const li = document.createElement("li"); li.append(compute_entry(fs, new Set([...seen, compute.id]))); item.children.append(li); item.article.querySelector("details")!.open = true }
            for (const fs of computes.values()) if (!seen.has(fs.id) && fs.saved?.grouping !== "computers" && fs.saved?.computers?.includes(compute.id)) { const li = document.createElement("li"); li.append(compute_entry(fs, new Set([...seen, compute.id]))); item.children.append(li); item.article.querySelector("details")!.open = true }
        }
        return item.article
    }
    function draw(): void {
        if (signal.aborted) return
        publish_computes()
        void home_controls().catch(report)
        drawing.abort(); drawing = new AbortController()
        const selected_router = virtual_network.routers.find(router => `router:${router.id}` === picked)
        remove.disabled = selected_router ? virtual_network.routers.length < 2 : !computes.get(picked)?.removable
        rename.disabled = !selected_router && !computes.has(picked)
        const grouped = new Set([...computes.values()].filter(fs => fs.saved?.grouping === "computers").flatMap(fs => fs.saved?.computers || []))
        const nodes = virtual_network.routers.map(router => {
            const id = `router:${router.id}`, item = settings_item(router.name, "compute", disclosures.get(`router:${router.id}`) ?? true), head = item.article.querySelector<HTMLElement>("summary")!
            item.article.dataset.routerId = router.id; head.toggleAttribute("data-selected", picked === id)
            head.addEventListener("dragover", event => { if (event.dataTransfer?.types.includes("application/x-jazu-compute")) event.preventDefault() }, { signal: drawing.signal })
            head.addEventListener("drop", event => { const compute = computes.get(event.dataTransfer?.getData("application/x-jazu-compute") || ""); if (!compute || compute.kind === "filesystem" || compute.real) return; event.preventDefault(); event.stopPropagation(); try { virtual_network.connect(compute.id, router.id); save_network(); network(); draw() } catch (error) { report(error) } }, { signal: drawing.signal })
            rename_input(head, id, router.name, async name => { router.name = name; save_network() })
            const activate = () => document.dispatchEvent(new Event("jazu:compute-selected"))
            bind_item_keys(head, id, activate)
            head.addEventListener("click", event => { if ((event.target as Element).closest("input")) return; event.preventDefault(); picked = picked === id ? selected : id; disclosures.set(id, picked === id); draw(); activate() }, { signal: drawing.signal })
            const info = document.createElement("p"); info.className = "desk_side_item_info"; info.textContent = text("compute_router_status").replace("{internet}", text(router.internet ? "compute_enabled" : "compute_disabled")).replace("{gateway}", router.gateway).replace("{mask}", router.mask)
            item.body.append(info)
            if (picked === id) {
                const form = document.createElement("form"), values = new Map<string, HTMLInputElement>()
                for (const [key, caption] of [["internet", text("compute_internet")], ["gateway", text("compute_gateway")], ["mask", text("compute_subnet_mask")]]) { const label = document.createElement("label"), input = document.createElement("input"); label.textContent = caption; input.setAttribute("aria-label", caption); input.type = key === "internet" ? "checkbox" : "text"; if (key === "internet") input.checked = router.internet; else input.value = String(router[key as keyof Router]); label.append(input); label.className = "compute_toggle"; form.append(key === "internet" ? label : outlined_field(caption, input)); values.set(key, input) }
                item.body.append(form)
                form.addEventListener("submit", event => { event.preventDefault(); (document.activeElement as HTMLElement)?.blur() }, { signal: drawing.signal })
                form.addEventListener("change", () => { const previous = { ...router }, clients = structuredClone(virtual_network.clients); try { const update: Router = { ...router, internet: values.get("internet")!.checked, gateway: values.get("gateway")!.value, mask: values.get("mask")!.value }; validate_router(update); Object.assign(router, update); for (const [id, client] of Object.entries(clients)) if (client.router === router.id) virtual_network.connect(id, router.id); save_network(); network(); draw() } catch (error) { Object.assign(router, previous); virtual_network.clients = clients; report(error) } }, { signal: drawing.signal })
            }
            for (const compute of computes.values()) if (compute.kind !== "filesystem" && !(compute.saved?.parent && computes.has(compute.saved.parent)) && !grouped.has(compute.id) && virtual_network.clients[compute.id]?.router === router.id) { const li = document.createElement("li"); li.append(compute_entry(compute)); item.children.append(li) }
            return item.article
        })
        for (const fs of computes.values()) if (fs.kind === "filesystem" && !(fs.parent && computes.has(fs.parent)) && (fs.saved?.grouping === "computers" || !fs.saved?.computers?.length)) {
            const item = compute_entry(fs)
            if (fs.saved?.grouping === "computers") { const list = item.querySelector<HTMLElement>(":scope > details > .desk_side_item_sub")!; for (const id of fs.saved.computers || []) { const compute = computes.get(id); if (compute) { const li = document.createElement("li"); li.append(compute_entry(compute)); list.append(li) } }; item.querySelector("details")!.open = true }
            nodes.push(item)
        }
        for (const compute of computes.values()) if (compute.kind !== "filesystem" && !compute.parent && !grouped.has(compute.id) && !virtual_network.clients[compute.id]) nodes.push(compute_entry(compute))
        entries.replaceChildren(...nodes)
    }
    document.addEventListener("jazu:auth", () => { void home_controls().catch(report) }, { signal })
    changed = draw; create.disabled = filesystem.disabled = true
    document.addEventListener("jazu:network-changed", () => { if (signal.aborted) return; load_network(true); draw() }, { signal })
    panel.addEventListener("jazu:map-connect", event => {
        const { from, to } = (event as CustomEvent<{ from: string, to: string }>).detail
        const router = virtual_network.routers.find(router => from === `entry:${router.id}`)
        const source = computes.get(from.replace(/^entry:/, "")), target = computes.get(to.replace(/^entry:/, ""))
        if (router && target && target.kind !== "filesystem") { try { virtual_network.connect(target.id, router.id); save_network(); network(); draw() } catch (error) { report(error) }; return }
        if (source?.kind === "filesystem" && target?.kind === "wasm") void attach(source, target, "filesystem").catch(report)
        else if (source?.kind === "wasm" && target?.kind === "filesystem") void attach(target, source, "computers").catch(report)
        else report(new Error(text("compute_connect_kinds")))
    }, { signal })
    initialized = filesystem_initialized().then(async () => {
        if (signal.aborted) return
        if (!computes.has("vfs")) { const root = fs_root(); let name = text("shared_computer"); try { const stored = localStorage.getItem("jazu:computer-name"); if (stored && stored !== "Computer 1") name = stored } catch {}; if (root) computes.set("vfs", { id: "vfs", name, kind: "wasm", root, removable: false }) }
        restored ??= restore_computes().catch(error => { restored = null; throw error }); await restored
        if (signal.aborted) return
        let previous = selected; try { previous = sessionStorage.getItem("jazu:compute") || (preferred && computes.has(preferred) ? preferred : previous) } catch {}
        const compute = computes.get(previous), permission = compute?.saved?.kind === "folder" && compute.connection?.queryPermission ? await compute.connection.queryPermission({ mode: "readwrite" }) : "granted"
        if (compute && !compute.connect && permission === "granted" && fs_root() !== compute.root) await select_compute(previous)
        network(); await sync_mounts(); desk.dataset.compute = selected; redraw(); draw(); create.disabled = filesystem.disabled = false
        menu_ready = true
    }).catch(report)
    // The map re-parents nodes by dragging: computer -> router, filesystem -> computer. An empty `to` detaches
    // (a computer loses its router and has nothing on eth0; a filesystem is unmounted).
    document.addEventListener("jazu:compute-move", event => {
        const { id, to, from } = (event as CustomEvent<{ id: string, to: string, from: string }>).detail
        const moved = computes.get(id), target = computes.get(to)
        void (async () => {
            if (!moved) return
            if (moved.kind === "filesystem") {
                if (to && target) await attach(moved, target, "filesystem")
                if (from && from !== to && moved.saved) { moved.saved.computers = (moved.saved.computers || []).filter(member => member !== from); await persist(moved) }
                await sync_mounts(); draw()
            } else {
                if (moved.parent) { draw(); return }
                if (to) virtual_network.connect(id, to); else delete virtual_network.clients[id]
                save_network(); network(); draw()
            }
        })().catch(report)
    }, { signal })
    return () => { menu_ready = false; abort.abort(); drawing.abort(); changed = () => {}; release(); panel.remove(); tab.remove() }
}
