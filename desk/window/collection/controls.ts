import { text, state, new_window } from "../../index.ts"
import type { desk_window } from "../../index.ts"
import { load_file, render_window } from "../index.ts"
import { zip_blob, available_name } from "../folder/files.ts"
import { entry_key, entry_name, is_directory, selected_entries, type Collection_Entry } from "./model.ts"
import { collection_icons } from "./icons.ts"
import { hiding_dotfiles, toggle_hidden } from "../../fs/opfs.ts"
import { mime_from_name } from "../../../shared/mime.ts"

export function collection_icon(name: keyof typeof collection_icons): HTMLSpanElement {
    const icon = document.createElement("span")
    icon.className = "desk_collection_icon"; icon.setAttribute("aria-hidden", "true")
    icon.textContent = state.data?.icons?.[collection_icons[name]] || ""
    return icon
}

function download(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob), link = document.createElement("a")
    link.href = url; link.download = name; document.body.append(link); link.click(); link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export async function download_collection(entries: Collection_Entry[], zipped = false, name = "files.zip"): Promise<void> {
    if (zipped) {
        const files = await Promise.all(entries.map(async entry => ({ name: entry.name + (is_directory(entry) ? "/" : ""), data: is_directory(entry) ? new Uint8Array() : new Uint8Array(await entry.file.arrayBuffer()) })))
        download(zip_blob(files), name)
    } else {
        const occupied = new Set<string>()
        for (const entry of entries) if (!is_directory(entry)) { const name = available_name(entry_name(entry), occupied); occupied.add(name); download(entry.file, name) }
    }
}

export type Collection_Actions = {
    entries(): Collection_Entry[], selected: Set<string>,
    rename(entry: Collection_Entry, name: string): void, remove(keys: Set<string>): void,
    append(entries: Collection_Entry[]): void, refresh(): void, upload(): void,
}
let clipboard: { entries: Collection_Entry[], source: Collection_Actions["entries"], keys: Set<string>, cut: boolean, owner: desk_window, remove: Collection_Actions["remove"] } | null = null

export function bind_collection_actions(item: desk_window, body: HTMLElement, status: HTMLElement, actions: Collection_Actions, signal: AbortSignal): { create_file(): void } {
    let menu: HTMLElement | null = null, form: HTMLElement | null = null
    const close = () => { menu?.remove(); menu = null }
    const report = (error: unknown) => { status.textContent = text(error instanceof Error ? error.message : String(error)) }
    const chosen = () => selected_entries(actions.entries(), actions.selected)
    const copy = (cut: boolean) => { clipboard = { entries: chosen(), source: actions.entries, keys: new Set(actions.selected), cut, owner: item, remove: actions.remove } }
    const paste = () => {
        if (!clipboard?.entries.length) return
        // Copy first; failed validation must never delete the original files.
        const held = clipboard
        const latest = held.cut && held.owner.el.isConnected ? selected_entries(held.source(), held.keys) : held.entries
        if (!latest.length) return
        const roots = latest.filter(entry => held.keys.has(entry_key(entry))).map(entry => entry.name)
        const entries = latest.map(entry => {
            const root = roots.find(root => entry.name === root || entry.name.startsWith(root + "/"))!
            return { ...entry, name: root.split("/").at(-1)! + entry.name.slice(root.length) }
        })
        if (held.cut && held.owner === item) {
            const directory = item.collection_directory || ""
            if (latest.some(entry => is_directory(entry) && (directory === entry.name || directory.startsWith(entry.name + "/")))) throw new Error("files_unsupported")
            if (roots.every(root => (root.includes("/") ? root.slice(0, root.lastIndexOf("/")) : "") === directory)) return
        }
        actions.append(entries)
        if (held.cut && held.owner.el.isConnected) { held.remove(held.keys); clipboard = null }
    }
    const ask = (action: "rename" | "delete" | "new_file" | "new_folder") => {
        const entries = chosen(), entry = entries.find(entry => actions.selected.has(entry_key(entry)))
        if (["rename", "delete"].includes(action) && !entry || action === "rename" && actions.selected.size !== 1) return
        form?.remove()
        const dialog = document.createElement("form"); form = dialog; dialog.className = "desk_folder_form"; dialog.setAttribute("role", "dialog"); dialog.setAttribute("aria-label", text(`files_${action}`))
        const label = document.createElement("label"); label.textContent = text(action === "delete" ? "files_confirm_delete" : `files_${action}`)
        const input = document.createElement("input"); input.setAttribute("aria-label", text("files_name")); input.value = action === "rename" ? entry_name(entry!) : ""; input.maxLength = 255; input.autocomplete = "off"
        if (action !== "delete") label.append(input)
        else label.append(document.createTextNode(` ${entries.length} ${text("folder_items")}`))
        const submit = document.createElement("button"); submit.type = "submit"; submit.textContent = text(action === "delete" ? "files_delete" : "files_ok")
        const cancel = document.createElement("button"); cancel.type = "button"; cancel.textContent = text("files_cancel"); cancel.addEventListener("click", () => dialog.remove())
        dialog.append(label, submit, cancel); body.insertBefore(dialog, body.querySelector(".desk_folder_grid"))
        dialog.addEventListener("submit", event => {
            event.preventDefault()
            try {
                if (action === "rename") actions.rename(entry!, input.value.trim())
                else if (action === "delete") actions.remove(new Set(actions.selected))
                else {
                    const name = input.value.trim(), mime = action === "new_folder" ? "inode/directory" : mime_from_name(name) || "text/plain"
                    actions.append([{ file: new Blob([], { type: mime }), name, mime }])
                }
                dialog.remove()
            } catch (error) { report(error) }
        })
        dialog.addEventListener("keydown", event => { if (event.key === "Escape") { event.stopPropagation(); cancel.click() } })
        ;(action === "delete" ? cancel : input).focus(); input.select()
    }
    const run = (action: string) => {
        close()
        try {
            if (["rename", "delete", "new_file", "new_folder"].includes(action)) ask(action as "rename" | "delete" | "new_file" | "new_folder")
            else if (action === "copy" || action === "cut") copy(action === "cut")
            else if (action === "paste") paste()
            else if (action === "download") { const entries = chosen(); void download_collection(entries, entries.some(is_directory)).catch(report) }
            else if (action === "upload") actions.upload()
            else if (action === "hidden") toggle_hidden()
            else if (action === "open") {
                const entries = chosen(), entry = entries.find(entry => actions.selected.has(entry_key(entry))), target = entry && new_window()
                if (!target || !entry) return
                if (!is_directory(entry)) { void load_file(target, entry.file, entry_name(entry)); return }
                target.folder_view = true; target.el.setAttribute("data-folder-view", ""); target.el.dataset.name = entry_name(entry)
                target.uploads = entries.filter(candidate => candidate !== entry).map(candidate => ({ ...candidate, id: crypto.randomUUID(), name: candidate.name.slice(entry.name.length + 1) }))
                const first = target.uploads.find(entry => !is_directory(entry))
                target.name = first ? entry_name(first) : entry_name(entry); target.file = first?.file || null; target.mime = first?.mime || ""
                render_window(target)
            }
        } catch (error) { report(error) }
    }
    body.addEventListener("contextmenu", event => {
        if ((event.target as Element).closest("input, textarea, .desk_folder_form")) return
        event.preventDefault(); document.dispatchEvent(new Event("jazu:folder:context-open"))
        const key = (event.target as Element).closest<HTMLElement>("[data-collection-key]")?.dataset.collectionKey
        if (key && !actions.selected.has(key)) { actions.selected.clear(); actions.selected.add(key); actions.refresh() }
        const popup = document.createElement("div"); menu = popup; popup.className = "desk_folder_context"; popup.setAttribute("role", "menu"); popup.setAttribute("aria-label", text("folder_context_menu"))
        const hidden = document.createElement("button"); hidden.type = "button"; hidden.setAttribute("role", "menuitemcheckbox"); hidden.setAttribute("aria-checked", String(hiding_dotfiles())); hidden.textContent = text("files_toggle_hidden"); hidden.addEventListener("click", () => run("hidden")); popup.append(hidden)
        const list = key ? ["open", "rename", "copy", "cut", "download", "delete", "paste"] : ["new_file", "new_folder", "paste", "upload"]
        for (const action of list) {
            const button = document.createElement("button"); button.type = "button"; button.setAttribute("role", "menuitem"); button.dataset.folderAction = action
            button.disabled = action === "paste" && !clipboard?.entries.length || ["rename", "open"].includes(action) && actions.selected.size !== 1
            const icon = document.createElement("span"); icon.setAttribute("aria-hidden", "true"); icon.textContent = state.data?.icons?.[({ new_file: "file_new", new_folder: "folder_new", open: "view" } as Record<string, string>)[action] || action] || ""
            button.append(icon, document.createTextNode(text(action === "open" ? "open_new_window" : `files_${action}`)))
            button.addEventListener("click", () => run(action)); popup.append(button)
        }
        document.body.append(popup)
        popup.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - popup.offsetWidth - 8))}px`
        popup.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - popup.offsetHeight - 8))}px`
        popup.querySelector<HTMLButtonElement>("button:enabled")?.focus()
    }, { signal })
    const outside = (event: Event) => { if (!menu?.contains(event.target as Node)) close() }
    document.addEventListener("pointerdown", outside, { capture: true, signal })
    document.addEventListener("jazu:folder:context-open", close, { signal })
    document.addEventListener("keydown", event => {
        if (menu) {
            if (["Escape", "Tab"].includes(event.key)) close()
            const buttons = [...menu?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? []], index = buttons.indexOf(document.activeElement as HTMLButtonElement)
            const next = event.key === "ArrowDown" ? (index + 1) % buttons.length : event.key === "ArrowUp" ? (index + buttons.length - 1) % buttons.length : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : -1
            if (next >= 0) { event.preventDefault(); buttons[next]?.focus() }
            return
        }
        if (!body.contains(document.activeElement) || (event.target as Element).closest("input, textarea, .desk_folder_form")) return
        const modifier = event.ctrlKey || event.metaKey
        const action = event.key === "F2" ? "rename" : event.key === "Delete" ? "delete" : modifier ? ({ c: "copy", x: "cut", v: "paste" } as Record<string, string>)[event.key.toLowerCase()] : ""
        if (action) { event.preventDefault(); run(action) }
        if (modifier && event.key.toLowerCase() === "a") { event.preventDefault(); actions.selected.clear(); for (const tile of body.querySelectorAll<HTMLElement>("[data-collection-key]")) actions.selected.add(tile.dataset.collectionKey!); actions.refresh() }
    }, { signal })
    signal.addEventListener("abort", () => { close(); form?.remove() }, { once: true })
    return { create_file: () => ask("new_file") }
}
