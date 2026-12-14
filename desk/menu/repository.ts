/** Files-selected repository metadata; public history remains supplied by the existing repository API. */
import { selected_directory } from "../fs/opfs.ts"
import { resolve } from "../fs/vfs.ts"
import { can_read } from "../fs/permissions.ts"
import type { file_handle } from "../fs/opfs.ts"
import { active_compute } from "./computes.ts"
import { text, new_window, focus_window } from "../index.ts"
import { open_source } from "../window/index.ts"

export function init_repository(desk: HTMLElement): () => void {
    const abort = new AbortController(), signal = abort.signal, side = desk.querySelector(".desk_side")!, tabs = side.querySelector(".desk_side_tabs_ul")!
    const li = document.createElement("li"), toggle = document.createElement("details"), summary = document.createElement("summary"), panel = document.createElement("div")
    toggle.className = "desk_side_tabs_drop"; toggle.name = "desk_side_tab"; toggle.dataset.path = "desk:versions"; summary.textContent = text("site_versions"); toggle.append(summary); li.append(toggle); li.hidden = true; tabs.append(li)
    panel.className = "desk_side_page"; panel.dataset.path = "desk:versions"; panel.dataset.menuName = "Versions"; panel.hidden = true; side.append(panel)
    let revision = 0
    const load = async () => {
        if (!toggle.open) return
        const mine = ++revision, directory = selected_directory() || "/", compute = active_compute().id, prefix = directory.replace(/\/$/, "") + "/.git"
        const fragment = document.createDocumentFragment()
        for (const name of ["HEAD", "packed-refs", "logs/HEAD"]) {
            const node = await resolve(`${prefix}/${name}`)
            if (!node || node.kind !== "file" || !can_read(node)) continue
            const file = await (node.handle as file_handle).getFile()
            if (file.size > 1024 * 1024) continue
            const contents = await file.text(), heading = document.createElement("h3"), pre = document.createElement("pre")
            heading.textContent = name === "logs/HEAD" ? text("site_ref_updates") : name; pre.textContent = name === "logs/HEAD" ? contents.split("\n").filter(Boolean).slice(-100).reverse().join("\n") : contents
            fragment.append(heading, pre)
        }
        const open = document.createElement("button"); open.type = "button"; open.textContent = text("site_open_repository")
        open.addEventListener("click", () => { const item = new_window(); if (item) { focus_window(item); void open_source(item, `file://${directory}`) } })
        fragment.append(open)
        if (!signal.aborted && revision === mine && compute === active_compute().id && directory === (selected_directory() || "/")) panel.replaceChildren(fragment)
    }
    const run = () => { void load().catch(error => { if (!signal.aborted) panel.textContent = error.message }) }
    toggle.addEventListener("toggle", run, { signal }); document.addEventListener("jazu:files:selection", run, { signal }); document.addEventListener("jazu:compute-selected", run, { signal })
    return () => { abort.abort(); li.remove(); panel.remove() }
}
