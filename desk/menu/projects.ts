/** Owner CMS project workspaces: resolve private codebases, mount revocable Files handles and choose host/shared execution. */
import { state, text, new_window, focus_window } from "../index.ts"
import { open_source } from "../window/index.ts"
import { active_compute, has_compute, select_compute } from "./computes.ts"
import { is_host_compute } from "../host/agent.ts"
import { mount_shared_project, select_file_path } from "../fs/opfs.ts"
import { remote_directory } from "../server/fs.ts"
import { valid_subdomain_id } from "../../shared/content/ids.ts"
import type { Editor_Command, Project_Workspace } from "../../shared/content/editor.ts"

export type Project_Client = (input: Editor_Command) => Promise<any>
type Mounted_Project = { workspace: Project_Workspace, command: Project_Client, release: () => void }
const mounted = new Map<string, Mounted_Project>()

export function selected_project(directory: string, compute: string): Mounted_Project | undefined {
    return [...mounted.values()].find(({ workspace }) => {
        const root = is_host_compute(compute) ? workspace.host_path : compute === "vfs" ? workspace.path : undefined
        return root && (directory === root || directory.startsWith(root + "/"))
    })
}
export function project_id(desk: HTMLElement): string | undefined {
    const path = desk.querySelector<HTMLElement>(".desk_site_map")?.dataset.sitePath || ""
    const id = /^\/projects\/([^/]+)$/.exec(path)?.[1]
    return id && valid_subdomain_id(id) ? id : undefined
}
export async function open_project(desk: HTMLElement, command: Project_Client, run = false, current = () => true, reveal = true): Promise<void> {
    const id = project_id(desk)
    if (!id) return
    const lang = desk.querySelector<HTMLElement>(".desk_site_map")!.dataset.siteLang!
    const request = { target: "project" as const, project: id, path: `/projects/${id}`, lang }
    const workspace: Project_Workspace = await command({ ...request, action: "read" })
    if (!current()) return
    let item = mounted.get(id)
    if (!item) {
        let active = true
        const client: Project_Client = async input => { if (!active) throw new Error(text("site_editor_unavailable")); return command({ ...input, ...request }) }
        const handle = remote_directory({ chunk_bytes: 256 * 1024, async fs(input) { return client({ ...request, action: "files", request: input }) } })
        const release = await mount_shared_project(id, handle)
        if (!current()) { active = false; release(); return }
        item = { workspace, command: client, release: () => { active = false; release() } }; mounted.set(id, item)
    } else item.workspace = workspace
    const host = is_host_compute(active_compute().id) && workspace.host_path && has_compute("host-computer")
    await select_compute(host ? "host-computer" : "vfs")
    if (!current()) return
    const path = host ? workspace.host_path! : workspace.path
    await select_file_path(path, true)
    state.desk?.setAttribute("data-cwd", path)
    document.dispatchEvent(new CustomEvent("jazu:files:selection", { detail: { path } }))
    if (run) {
        if (matchMedia("(orientation: portrait)").matches) document.getElementById("head_menu")?.removeAttribute("open")
        const window = new_window()
        if (window) { focus_window(window); await open_source(window, host ? "host:" : "pid:") }
    } else if (reveal) {
        const toggle = desk.querySelector<HTMLDetailsElement>('.desk_side_tabs_drop[data-path="file:///"]')
        if (toggle) toggle.open = true
    }
}
export function forget_projects(): void { for (const item of mounted.values()) item.release(); mounted.clear() }
