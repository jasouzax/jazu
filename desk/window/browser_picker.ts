/* Native browser uploads and extension folders use a disposable desk window and the existing folder viewer.
 * Browsing stays on the host filesystem without changing Computes or exposing bytes to a website before confirmation. */
import { new_window, close_window, text, type desk_window } from "../index.ts"
import { render_window } from "./index.ts"
import { folder_body } from "./folder.ts"
import { desktop_request } from "../host/desktop.ts"
import { remote_directory } from "../server/fs.ts"
import { filesystem_node, type fs_node } from "../fs/opfs.ts"
import { resolve } from "../fs/vfs.ts"

export function browser_picker(directory: boolean, multiple = false, signal?: AbortSignal): Promise<string[] | null> {
    if (signal?.aborted) return Promise.resolve(null)
    const item = new_window()
    if (!item) return Promise.resolve(null)
    return new Promise(done => {
        const root = filesystem_node(remote_directory({ fs: request => desktop_request({ op: "fs", request }) }))
        const body = document.createElement("div"), nav = document.createElement("div"), location = document.createElement("p"), chosen = document.createElement("p"), content = document.createElement("div"), actions = document.createElement("div")
        nav.className = "desk_save_location"; actions.className = "desk_dialog_actions"
        body.className = "server_site"; chosen.setAttribute("role", "status")
        let current = root, view = new AbortController(), ended = false
        const selected = new Set<string>()
        const finish = (paths: string[] | null) => {
            if (ended) return
            ended = true; view.abort(); signal?.removeEventListener("abort", cancel)
            delete item.transient; done(paths); close_window(item)
        }
        const cancel = () => finish(null)
        const button = (label: string, action: () => void) => { const element = document.createElement("button"); element.type = "button"; element.textContent = text(label); element.addEventListener("click", action); return element }
        const up = button("folder_up", () => { if (current.parent) browse(current.parent) })
        const accept = button("files_ok", () => finish(directory ? [current.path] : [...selected]))
        const browse = (node: fs_node) => {
            view.abort(); view = new AbortController(); current = node; selected.clear()
            item.path = `file://${node.path}`; location.textContent = node.path; up.disabled = !node.parent; accept.disabled = !directory; chosen.textContent = ""
            content.replaceChildren(folder_body(item, view.signal, {
                resolve: path => resolve(path, root),
                open: entry => {
                    if (entry.kind === "dir") { browse(entry); return }
                    if (directory) return
                    if (!multiple) selected.clear()
                    if (selected.has(entry.path)) selected.delete(entry.path); else selected.add(entry.path)
                    accept.disabled = !selected.size
                    chosen.textContent = `${text("browser_selected")}: ${[...selected].join(", ")}`
                },
            }))
        }
        nav.append(up, location); actions.append(button("files_cancel", cancel), accept); body.append(nav, content, chosen, actions)
        item.name = text(directory ? "browser_select_folder" : "browser_select_file")
        item.el.dataset.transient = "true"
        item.transient = { body, close: cancel }; render_window(item); browse(root)
        signal?.addEventListener("abort", cancel, { once: true })
    })
}
