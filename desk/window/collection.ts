/** Window-local file collections. Derived folders convert each entry independently. */
import { text, state, focus_window, type desk_window } from "../index.ts"
import { detect_mimes } from "../mime/detect.ts"
import { mime_icon } from "../action/resource.ts"
import { override_navigation } from "../action/history.ts"
import { forget_edits, flow_kind_of } from "../plugin/flow.ts"
import { available_converters } from "../conversion/index.ts"
import { execute, route } from "../conversion/graph.ts"
import { open_source, render_window } from "./index.ts"

type Entry = NonNullable<desk_window["uploads"]>[number]
type Derived = { inputs: Entry[], mime: string, options: string, entries: (Entry | null)[] }
const derived = new WeakMap<desk_window, Derived>()
const uploading = new WeakMap<desk_window, Promise<void>>()

export function collection_active(item: desk_window): boolean {
    return Boolean(item.folder_view && !item.path && item.pid === null && (item.uploads || (item.parent && !item.picks.own)))
}

export function add_uploads(item: desk_window, files: File[]): Promise<void> {
    // Serialize picker/drop batches so a slower MIME detector cannot lose a batch.
    const task = (uploading.get(item) ?? Promise.resolve()).catch(() => {}).then(async () => {
        const entries = await Promise.all(files.map(async file => ({ file, name: file.name, mime: (await detect_mimes(file, file.name))[0] || file.type })))
        if (!entries.length || !item.el.isConnected) return
        item.uploads = [...(item.uploads ?? []), ...entries]
        if (item.parent) item.picks.own = true
        item.collection_index = null
        select(item, item.uploads[0])
        render_window(item)
        if (state.desk?.dataset.options) {
            const child = state.windows.find(window => window.parent === item)
            if (child) focus_window(child)
        }
    })
    uploading.set(item, task)
    return task
}

function select(item: desk_window, entry: Entry): void {
    forget_edits(item)
    item.file = entry.file; item.name = entry.name; item.mime = entry.mime
    item.path = ""; item.pid = null; item.error = ""; item.save = null
    item.candidates = [entry.mime]; item.icon = mime_icon(entry.mime)
    item.mode ||= "view"
}

export function collection_body(item: desk_window, signal: AbortSignal): HTMLElement | null {
    if (!item.folder_view || item.path || item.pid !== null) return null
    const parent = item.parent && !item.picks.own ? item.parent : null
    // A folder child can also wrap an ordinary, single-file parent.
    const inputs = item.uploads ?? parent?.uploads ?? (parent?.file ? [{ file: parent.file, name: parent.name, mime: parent.mime }] : [])
    const converting = Boolean(parent && flow_kind_of(item) === "convert")
    let cache = derived.get(item)
    const options = JSON.stringify(item.conversion ?? {})
    const target_mime = converting ? item.mime : ""
    if (!cache || cache.mime !== target_mime || cache.options !== options || cache.inputs.length !== inputs.length || cache.inputs.some((entry, index) => entry.file !== inputs[index].file || entry.mime !== inputs[index].mime || entry.name !== inputs[index].name)) {
        const existed = Boolean(cache)
        const previous = cache?.mime === target_mime && cache.options === options
            ? new Map(cache.inputs.map((entry, index) => [entry, cache!.entries[index]])) : null
        cache = { inputs, mime: target_mime, options, entries: inputs.map(entry => converting ? previous?.get(entry) ?? null : entry) }
        derived.set(item, cache)
        if (existed) item.collection_index = null
    }
    const current = cache
    const list = () => { item.path = ""; item.collection_index = null; render_window(item) }
    const open = (index: number) => {
        const entry = current.entries[index]
        if (!entry) return
        select(item, entry); item.collection_index = index; render_window(item)
    }
    const selected = item.collection_index != null && current.entries[item.collection_index]
    const cleanup = override_navigation(item, {
        path: selected ? `files:///${selected.name}` : "files:///", can_back: Boolean(selected), can_forward: false,
        open: uri => {
            if (["files:", "files://", "files:///", ""].includes(uri)) list()
            else if (!uri.startsWith("files:")) void open_source(item, uri)
        },
        navigate: action => { if (action === "previous") list(); else if (action === "refresh") render_window(item) },
    })
    signal.addEventListener("abort", cleanup, { once: true })
    if (selected) return null
    const body = document.createElement("div"); body.className = "desk_wbox_body_folder desk_wbox_body_collection"
    const status = document.createElement("p"); status.className = "desk_folder_status"; status.setAttribute("role", "status")
    status.textContent = inputs.length ? `${inputs.length} ${text("folder_items")}` : text("files_empty")
    const grid = document.createElement("ul"); grid.className = "desk_folder_grid"; grid.setAttribute("aria-label", text("folder_contents"))
    body.append(status)
    if (!parent) {
        const label = document.createElement("label"); label.className = "desk_wbox_body_empty_upload"
        const caption = document.createElement("span"); caption.textContent = text("files_upload")
        const input = document.createElement("input"); input.type = "file"; input.multiple = true; input.accept = item.el.dataset.accept || ""
        input.className = "desk_wbox_body_empty_input"; input.setAttribute("aria-label", text("files_upload"))
        label.append(caption, input); body.append(label)
    }
    body.append(grid)
    const buttons = inputs.map((entry, index) => {
        const row = document.createElement("li"); row.className = "desk_folder_entry"
        const button = document.createElement("button"); button.type = "button"; button.className = "desk_folder_tile"
        const name = document.createElement("span"); name.className = "desk_folder_name"
        const preview = document.createElement("span"); preview.className = "desk_folder_preview"
        const show = (output: Entry | null) => {
            button.disabled = !output; name.textContent = output?.name || entry.name
            preview.replaceChildren()
            if (output?.mime.startsWith("image/")) {
                const image = document.createElement("img"); image.alt = ""; image.loading = "lazy"
                const url = URL.createObjectURL(output.file); image.src = url; preview.append(image)
                signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true })
            } else {
                const icon = document.createElement("span"); icon.className = "desk_folder_glyph"; icon.setAttribute("aria-hidden", "true")
                icon.textContent = mime_icon(output?.mime || current.mime) || state.data?.file_icon || ""; preview.append(icon)
            }
        }
        show(current.entries[index]); button.append(preview, name); row.append(button); grid.append(row)
        button.addEventListener("click", () => open(index))
        return { show, name }
    })
    if (converting) void (async () => {
        // Bound converter work: large batches must not start one WASM runtime per file.
        for (const [index, input] of inputs.entries()) {
            if (signal.aborted) return
            if (current.entries[index]) continue
            try {
                const edges = await available_converters({ mime: input.mime, path: "", mode: parent!.mode })
                signal.throwIfAborted()
                const path = route(edges, input.mime, current.mime)
                if (!path) throw new Error(text("conversion_unavailable").replace("{from}", input.mime).replace("{to}", current.mime))
                const file = await execute(path, input.file, item.conversion ?? {}, signal)
                if (signal.aborted) return
                const name = path.length ? input.name.replace(/\.[^.]+$/, "") + "." + path.at(-1)!.extension : input.name
                const entry = { file, name, mime: current.mime }; current.entries[index] = entry
                buttons[index].show(entry)
            } catch (error) {
                if (signal.aborted) return
                buttons[index].name.textContent = `${input.name}: ${String(error)}`
            }
        }
    })()
    return body
}
