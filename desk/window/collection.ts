/** Window-local folders share file operations while deriving outputs from their parent. */
import { text, state, focus_window, type desk_window } from "../index.ts"
import { detect_mimes } from "../mime/detect.ts"
import { mime_icon, set_mime } from "../action/resource.ts"
import { mime_info_of } from "../../shared/mime.ts"
import { override_navigation } from "../action/history.ts"
import { forget_edits, flow_kind_of, refresh_children, latest_bytes, subscribe_edits, resource_identity } from "../plugin/flow.ts"
import { available_converters } from "../conversion/index.ts"
import { execute, route, normalize_mime } from "../conversion/graph.ts"
import { convert_images } from "../conversion/image_pdf.ts"
import { image_sources } from "../../shared/conversions.ts"
import { open_source, render_window } from "./index.ts"
import { selection_click, type file_selection } from "./folder/selection.ts"
import { hiding_dotfiles } from "../fs/opfs.ts"
import { bind_collection_actions, collection_icon, download_collection } from "./collection/controls.ts"
import { append_entries, delete_entries, edited_entries, entry_directory, entry_key, entry_name, is_directory, rename_entry, selected_entries, type Collection_Entry as Entry } from "./collection/model.ts"
import { compile_collection_file } from "./development.ts"
import { local_program } from "./development/session.ts"
import { imports_from_files, type imported_entry } from "./folder/drop.ts"
export type { Collection_Entry } from "./collection/model.ts"

type Derived = { inputs: Entry[], combined: boolean, mime: string, options: string, entries: (Entry[] | null)[], errors: Map<string, string>, listeners: Set<() => void> }
const derived = new WeakMap<desk_window, Derived>()
const jobs = new WeakMap<desk_window, { cache: Derived, controller: AbortController }>()
const uploading = new WeakMap<desk_window, { identity: object, task: Promise<void> }>()
const selections = new WeakMap<desk_window, file_selection>()
const edited_blobs = new WeakMap<desk_window, { source: Blob, bytes: Uint8Array, file: Blob }>()

function current_file(item: desk_window, source: Blob, mime: string): Blob {
    const bytes = latest_bytes(item)
    if (!bytes) return source
    let edited = edited_blobs.get(item)
    if (!edited || edited.source !== source || edited.bytes !== bytes) {
        edited = { source, bytes, file: new Blob([new Uint8Array(bytes)], { type: mime }) }; edited_blobs.set(item, edited)
    }
    return edited.file
}

export function collection_active(item: desk_window): boolean {
    return Boolean(item.folder_view && !item.path && item.pid === null && (item.uploads || (item.parent && !item.picks.own)))
}

function raw_entries(item: desk_window): Entry[] {
    return item.uploads ?? edited_entries(item, derived.get(item)?.entries.flatMap(entries => entries ?? []) ?? [])
}

export function collection_entries(item: desk_window): Entry[] {
    const entries = raw_entries(item)
    const selected = item.collection_index != null ? entries[item.collection_index] : null
    if (!selected || !latest_bytes(item)) return entries
    return entries.map(entry => entry === selected ? { ...entry, file: current_file(item, selected.file, selected.mime) } : entry)
}
const pending = (item: desk_window): boolean => {
    const cache = derived.get(item)
    if (!cache) return false
    if (cache.combined) return cache.inputs.some(entry => !is_directory(entry)) && !cache.entries[0] && !cache.errors.size
    const active = new Set(edited_entries(item, cache.inputs).map(entry_key))
    return cache.inputs.some((input, index) => active.has(entry_key(input)) && !cache.entries[index] && !cache.errors.has(entry_key(input)))
}

function changed(item: desk_window): void {
    item.collection_revision = (item.collection_revision || 0) + 1
    item.collection_index = null
    if (!item.parent || item.picks.own) {
        const entry = item.uploads?.find(entry => !is_directory(entry))
        if (entry) select(item, entry)
        else { item.file = null; item.name = ""; item.path = ""; forget_edits(item) }
    } else { item.file = null; item.name = ""; item.path = ""; forget_edits(item) }
    render_window(item)
    document.dispatchEvent(new Event("jazu:desk:change"))
}

function append(item: desk_window, entries: Entry[], directory = item.collection_directory || ""): void {
    append_entries(item, collection_entries(item), entries, { directory })
}

export async function add_uploads(item: desk_window, files: File[]): Promise<void> {
    return add_imports(item, imports_from_files(files))
}

export function add_imports(item: desk_window, imports: imported_entry[]): Promise<void> {
    const identity = resource_identity(item), previous = uploading.get(item)
    const directory = item.collection_directory || "", destination = collection_entries(item).find(entry => is_directory(entry) && entry.name === directory)
    const destination_key = destination && entry_key(destination)
    const current = () => item.el.isConnected && resource_identity(item) === identity
    // A failed batch reports through its caller, but must not poison later uploads.
    // A replacement resource must also bypass an uncooperative old native read.
    const task = (previous?.identity === identity ? previous.task : Promise.resolve()).catch(() => {}).then(async () => {
        if (!current()) return
        try {
            const entries: Entry[] = [], rejected: string[] = [], accepts = item.el.dataset.accept?.split(",").map(value => value.trim().toLowerCase()).filter(Boolean) || []
            const read = async (entry: imported_entry, directory = ""): Promise<void> => {
                if (!current()) return
                const name = directory ? `${directory}/${entry.name}` : entry.name
                if (entry.kind === "directory") {
                    entries.push({ file: new Blob(), name, mime: "inode/directory" })
                    for await (const child of entry.entries()) {
                        if (!current()) return
                        await read(child, name)
                    }
                } else {
                    const file = await entry.file()
                    if (!current()) return
                    const mime = (await detect_mimes(file, file.name))[0] || file.type
                    if (!current()) return
                    if (accepts.length && !accepts.some(value => value.startsWith(".") ? file.name.toLowerCase().endsWith(value) : value.endsWith("/*") ? mime.startsWith(value.slice(0, -1)) : mime === value)) { rejected.push(name); return }
                    entries.push({ file, name, mime })
                }
            }
            for (const entry of imports) {
                if (!current()) return
                await read(entry)
            }
            if (!current()) return
            if (entries.length) {
                const target = directory ? collection_entries(item).find(entry => is_directory(entry) && entry_key(entry) === destination_key) : undefined
                if (directory && !target) throw new Error(`${text("files_open_failed")}: ${directory}`)
                if (!item.parent || item.picks.own) item.uploads ??= []
                append(item, entries, target?.name || ""); changed(item)
            }
            if (rejected.length) {
                item.error = text("conversion_rejected").replace("{count}", String(rejected.length)).replace("{names}", rejected.slice(0, 5).join(", ")).replace("{accept}", item.el.dataset.accept || "")
                render_window(item)
            }
            if (entries.length && !rejected.length && state.focused === item && (state.desk?.dataset.options || state.desk?.dataset.workflow)) {
                const child = state.windows.find(window => window.parent === item)
                if (child) focus_window(child)
            }
        } catch (error) { if (current()) throw error } // Replaced/closed resources cannot publish stale read errors.
    })
    const batch = { identity, task }
    uploading.set(item, batch)
    const settled = () => { if (uploading.get(item) === batch) uploading.delete(item) }
    void task.then(settled, settled)
    return task
}

function select(item: desk_window, entry: Entry): void {
    forget_edits(item)
    item.file = entry.file; item.name = entry_name(entry); item.mime = entry.mime
    item.path = ""; item.pid = null; item.error = ""; item.save = null
    if (state.desk?.dataset.workflow === "development" && !is_directory(entry)) {
        const key = entry_key(entry)
        item.save = file => local_program(item).save_file(key, file)
    }
    item.candidates = [entry.mime]; item.icon = mime_icon(entry.mime); item.mode ||= "view"
}


export function cancel_collection(item: desk_window): void { jobs.get(item)?.controller.abort(); jobs.delete(item) }
export function dispose_collection(item: desk_window): void { cancel_collection(item); derived.delete(item); selections.delete(item); edited_blobs.delete(item) }

function publish(item: desk_window, cache: Derived): void {
    for (const listener of cache.listeners) listener()
    item.collection_revision = (item.collection_revision || 0) + 1
    refresh_children(item); document.dispatchEvent(new Event("jazu:desk:change"))
}

function start_collection_job(item: desk_window, parent: desk_window, current: Derived): void {
    if (jobs.get(item)?.cache === current) return
    const active = new Set(edited_entries(item, current.inputs).map(entry_key))
    if (current.combined ? !pending(item) : !current.inputs.some((source, index) => active.has(entry_key(source)) && !current.entries[index])) return
    cancel_collection(item); current.errors.clear()
    const job = { cache: current, controller: new AbortController() }, signal = job.controller.signal
    const options = { ...item.conversion }, development = item.development === "python" || item.development === "c" ? item.development : undefined, mode = parent.mode, path_hint = collection_active(parent) ? "" : parent.path
    jobs.set(item, job)
    void (async () => {
        if (current.combined) {
            try {
                const file = await convert_images(current.inputs.filter(entry => !is_directory(entry)), options, signal)
                if (signal.aborted || !item.el.isConnected) return
                current.entries[0] = [{ id: "image-pdf", file, name: "images.pdf", mime: "application/pdf" }]
            } catch (error) { if (signal.aborted) return; current.errors.set("image-pdf", String(error)) }
            publish(item, current)
            return
        }
        for (const [index, source] of current.inputs.entries()) {
            if (signal.aborted || !item.el.isConnected) return
            const key = entry_key(source)
            if (current.entries[index] || !edited_entries(item, current.inputs).some(entry => entry_key(entry) === key)) continue
            try {
                let files: Blob[], extension: string, multiple = false
                if (development) { files = [await compile_collection_file(source.file, development, signal)]; extension = development === "c" ? "wasm" : "pyc" }
                else {
                    const edges = await available_converters({ mime: source.mime, path: path_hint, mode }); signal.throwIfAborted()
                    const path = route(edges, source.mime, current.mime)
                    if (!path) throw new Error(text("conversion_unavailable").replace("{from}", source.mime).replace("{to}", current.mime))
                    const converter = path.length === 1 ? path[0] : null
                    multiple = !!converter?.run_many
                    files = converter?.run_many ? await converter.run_many(source.file, options, signal) : [await execute(path, source.file, options, signal)]
                    extension = path.at(-1)?.extension || source.name.split(".").at(-1)!
                    if (multiple && files.some(file => normalize_mime(file.type) !== current.mime)) throw new Error("Converter returned an unexpected output format")
                }
                if (signal.aborted || !item.el.isConnected) return
                const selected = item.collection_index != null ? raw_entries(item)[item.collection_index] : null
                current.errors.delete(key)
                current.entries[index] = files.map((file, index) => ({ id: multiple ? `${key}:page:${index + 1}` : key, file, name: source.name.replace(/\.[^/.]+$/, "") + (multiple ? `-page-${index + 1}` : "") + "." + extension, mime: file.type || current.mime }))
                if (selected) item.collection_index = raw_entries(item).findIndex(entry => entry_key(entry) === entry_key(selected))
            } catch (error) { if (signal.aborted) return; current.errors.set(key, String(error)) }
            publish(item, current)
        }
    })().finally(() => { if (jobs.get(item) === job) jobs.delete(item) })
}

export function collection_body(item: desk_window, signal: AbortSignal): HTMLElement | null {
    if (!item.folder_view || item.path || item.pid !== null) { cancel_collection(item); return null }
    const parent = item.parent && !item.picks.own ? item.parent : null
    if (parent) signal.addEventListener("abort", subscribe_edits(parent, () => render_window(item)), { once: true })
    if (!parent) {
        if (!item.uploads) {
            item.uploads = collection_entries(item)
            item.collection_extra = undefined; item.collection_edits = undefined
        }
        for (const entry of item.uploads) entry.id ??= crypto.randomUUID()
    }
    const inputs = parent ? collection_active(parent) ? collection_entries(parent) : parent.file ? [{ id: `single:${parent.path || parent.name}`, file: current_file(parent, parent.file, parent.mime), name: parent.name, mime: parent.mime }] : [] : item.uploads!
    const converting = Boolean(parent && (flow_kind_of(item) === "convert" || item.development))
    const options = JSON.stringify([item.conversion ?? {}, item.development, parent?.mode]), target_mime = converting ? item.development === "c" ? "application/wasm" : item.development === "python" ? "application/x-python-code" : (item.collection_mime ??= item.mime) : ""
    if (converting) item.collection_mime = target_mime
    const combined = converting && !item.development && target_mime === "application/pdf" && inputs.every(entry => is_directory(entry) || image_sources.includes(entry.mime))
    let cache = derived.get(item)
    if (!cache || cache.mime !== target_mime || cache.options !== options || cache.inputs.length !== inputs.length || cache.inputs.some((entry, index) => entry.file !== inputs[index].file || entry.mime !== inputs[index].mime || entry.name !== inputs[index].name || entry_key(entry) !== entry_key(inputs[index]))) {
        const existed = Boolean(cache), previous = cache?.mime === target_mime && cache.options === options ? cache : null
        const entries = combined ? (inputs.some(entry => !is_directory(entry)) ? [null] : []) : inputs.map(entry => {
            if (!converting || is_directory(entry)) return [entry]
            const index = previous?.inputs.findIndex(input => entry_key(input) === entry_key(entry) && input.file === entry.file && input.name === entry.name && input.mime === entry.mime) ?? -1
            return index >= 0 ? previous!.entries[index] : null
        })
        cache = { inputs, combined, mime: target_mime, options, entries, errors: new Map(), listeners: new Set() }; cancel_collection(item); derived.set(item, cache)
        if (existed || parent) item.collection_index = null
    }
    const current = cache
    if (converting) start_collection_job(item, parent!, current)
    const all = () => collection_entries(item)
    let directory = item.collection_directory || ""
    if (directory && !all().some(entry => is_directory(entry) && entry.name === directory)) item.collection_directory = directory = ""
    const list = (path = directory) => { item.path = ""; item.collection_directory = path; item.collection_index = null; selections.delete(item); render_window(item) }
    const open = (entry: Entry) => {
        if (is_directory(entry)) { list(entry.name); return }
        select(item, entry); item.collection_index = all().findIndex(candidate => entry_key(candidate) === entry_key(entry)); render_window(item)
    }
    const selected = item.collection_index != null && all()[item.collection_index]
    const cleanup = override_navigation(item, {
        path: selected || directory ? `files:///${selected && selected.name || directory}` : "files://", can_back: Boolean(selected || directory), can_forward: false,
        open: uri => {
            if (["files:", "files://", "files:///", ""].includes(uri)) list("")
            else if (uri.startsWith("files:")) {
                const name = uri.replace(/^files:\/\/*/, "").replace(/\/$/, "")
                const entry = all().find(entry => entry.name === name); if (entry) open(entry)
            } else void open_source(item, uri)
        },
        navigate: action => { if (action === "previous") list(selected ? directory : directory.includes("/") ? directory.slice(0, directory.lastIndexOf("/")) : ""); else if (action === "refresh") render_window(item) },
    })
    signal.addEventListener("abort", cleanup, { once: true })
    if (selected) return null
    const body = document.createElement("div"); body.className = "desk_wbox_body_folder desk_wbox_body_collection"; body.tabIndex = 0
    const toolbar = document.createElement("div"); toolbar.className = "desk_collection_toolbar"
    const status = document.createElement("p"); status.className = "desk_folder_status"; status.setAttribute("role", "status")
    const controls = document.createElement("div"); controls.className = "desk_collection_controls"
    toolbar.append(status, controls); body.append(toolbar)
    const backdrop = document.createElement("div"); backdrop.className = "desk_collection_backdrop"; backdrop.setAttribute("aria-hidden", "true")
    body.append(backdrop)
    const grid = document.createElement("ul"); grid.className = "desk_folder_grid"; grid.setAttribute("aria-label", text("folder_contents")); grid.setAttribute("role", "list")
    body.append(grid)
    const errors = document.createElement("p"); errors.className = "desk_collection_errors"; errors.setAttribute("role", "alert"); errors.hidden = true; body.append(errors)
    const report = (error: unknown) => { status.textContent = String(error) }
    const input = document.createElement("input"); input.type = "file"; input.multiple = true; input.accept = item.el.dataset.accept || ""; input.className = "desk_wbox_body_empty_input"; input.setAttribute("aria-label", text("files_upload"))
    if (!parent) {
        const upload = document.createElement("label"); upload.className = "desk_collection_upload"; const caption = document.createElement("span"); caption.textContent = text("files_upload"); upload.append(collection_icon("upload"), caption, input); controls.append(upload)
    } else { input.hidden = true; body.append(input) }
    const downloads = document.createElement("div"); downloads.className = "desk_collection_downloads"
    const direct = document.createElement("button"), zip = document.createElement("button")
    direct.type = zip.type = "button"; direct.className = "desk_collection_download"; zip.className = "desk_collection_zip"
    const caption = document.createElement("span"); caption.textContent = text("files_download"); direct.append(collection_icon("download"), caption); zip.append(collection_icon("zip")); zip.setAttribute("aria-label", text("collection_download_zip")); zip.title = text("collection_download_zip")
    const exported = () => all().filter(entry => !directory || entry.name.startsWith(directory + "/")).map(entry => ({ ...entry, name: directory ? entry.name.slice(directory.length + 1) : entry.name }))
    direct.addEventListener("click", () => { void download_collection(exported()).catch(report) }); zip.addEventListener("click", () => { void download_collection(exported(), true, (item.el.dataset.name || "files") + ".zip").catch(report) })
    if (parent) { downloads.append(direct, zip); controls.append(downloads) }
    if (parent && !item.development) {
        const format = document.createElement("details"), summary = document.createElement("summary"), options = document.createElement("ul")
        format.className = "list end desk_collection_format"; format.name = "droplist"
        summary.className = "list_summ"; summary.setAttribute("aria-label", text("conversion_format")); summary.textContent = mime_info_of(item.collection_mime || item.mime)?.label || text("conversion_choose")
        options.className = "list_drop"; options.setAttribute("role", "menu"); format.append(summary, options)
        controls.insertBefore(format, downloads)
        const mime = collection_entries(parent).find(entry => !is_directory(entry))?.mime || parent.mime || ""
        void available_converters({ mime, path: parent.path, mode: parent.mode }).then(edges => {
            if (signal.aborted) return
            const current = item.collection_mime || item.mime
            const targets = [...new Set([current, ...edges.map(edge => edge.to)])].filter(target => target && (target === current || route(edges, mime, target)))
            for (const target of targets) {
                const row = document.createElement("li"), option = document.createElement("button")
                row.className = "list_drop_li"; option.type = "button"; option.setAttribute("role", "menuitemradio"); option.setAttribute("aria-checked", String(target === current)); option.textContent = mime_info_of(target)?.label || target
                option.addEventListener("click", () => { format.open = false; set_mime(item, target) }); row.append(option); options.append(row)
            }
        }).catch(report)
    }
    let selection = selections.get(item) ?? { selection: new Set<string>(), anchor: null, range_base: null }
    selections.set(item, selection)
    const tiles = new Map<string, { row: HTMLElement, button: HTMLButtonElement, label: HTMLElement, entry: Entry }>()
    const visible = () => all().filter(entry => entry_directory(entry) === directory && (!hiding_dotfiles() || !entry_name(entry).startsWith(".")))
    document.addEventListener("jazu:files:hidden", () => { selections.delete(item); render_window(item) }, { signal })
    const repaint_selection = () => { for (const [key, tile] of tiles) { tile.button.setAttribute("aria-pressed", String(selection.selection.has(key))); tile.row.classList.toggle("is_selected", selection.selection.has(key)) } }
    const update_state = () => {
        const waiting = converting && pending(item) || Boolean(parent && collection_active(parent) && pending(parent)), import_error = !parent && item.error, failed = current.errors.size > 0 || Boolean(import_error)
        const kind = !parent ? "upload" : waiting ? "loading" : failed ? "error" : !inputs.length && !(item.collection_extra?.length) ? "empty" : "output"
        body.dataset.collectionState = kind; body.setAttribute("aria-busy", String(Boolean(waiting)))
        backdrop.replaceChildren()
        if (kind !== "output") {
            const message = document.createElement("span")
            message.textContent = text(kind === "upload" ? "drop_file_or_upload" : kind === "empty" ? item.development ? "collection_empty_compile" : "collection_empty_convert" : kind === "error" ? "collection_failed" : item.development ? "collection_compiling" : "collection_converting")
            backdrop.append(collection_icon(kind === "upload" ? "upload" : kind === "empty" ? "empty" : "loading"), message)
        }
        downloads.hidden = kind !== "output"; direct.disabled = !exported().some(entry => !is_directory(entry)); zip.disabled = !exported().length
        const count = visible().length
        status.textContent = kind === "loading" ? text(item.development ? "collection_compiling" : "collection_converting") : kind === "empty" ? text(item.development ? "collection_empty_compile" : "collection_empty_convert") : `${count} ${text("folder_items")}`
        if (parent && kind === "output") {
            const original = inputs.reduce((size, entry) => size + entry.file.size, 0), output = all().reduce((size, entry) => size + entry.file.size, 0)
            status.textContent += ` · ${text("conversion_size").replace("{input}", (original / 1024).toFixed(1)).replace("{output}", (output / 1024).toFixed(1))}`
        }
        errors.hidden = !failed; errors.textContent = [import_error || "", ...[...current.errors].map(([key, error]) => `${inputs.find(entry => entry_key(entry) === key)?.name || ""}: ${error}`)].filter(Boolean).join("\n")
    }
    const draw = () => {
        // This body only grows as conversions finish; full edits re-render through changed().
        const entries = visible(), keys = new Set(entries.map(entry_key))
        for (const [key, tile] of tiles) if (!keys.has(key)) { tile.row.remove(); tiles.delete(key) }
        for (const entry of entries) {
            const key = entry_key(entry); if (tiles.has(key)) continue
            const row = document.createElement("li"); row.className = "desk_folder_entry"; row.dataset.collectionKey = key; row.setAttribute("role", "presentation")
            const button = document.createElement("button"); button.type = "button"; button.className = "desk_folder_tile"; button.draggable = true
            const name = document.createElement("span"); name.className = "desk_folder_name"; name.textContent = entry_name(entry)
            const preview = document.createElement("span"); preview.className = "desk_folder_preview"
            if (entry.mime.startsWith("image/")) {
                const image = document.createElement("img"); image.alt = ""; image.loading = "lazy"; const url = URL.createObjectURL(entry.file); image.src = url; preview.append(image); signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true })
            } else { const icon = document.createElement("span"); icon.className = "desk_folder_glyph"; icon.setAttribute("aria-hidden", "true"); icon.textContent = is_directory(entry) ? state.data?.folder_icon || "" : mime_icon(entry.mime) || state.data?.file_icon || ""; preview.append(icon) }
            button.append(preview, name); row.append(button); grid.append(row); tiles.set(key, { row, button, label: name, entry })
            button.addEventListener("click", event => {
                const next = selection_click(selection, visible().map(entry_key), key, event.ctrlKey || event.metaKey, event.shiftKey)
                selection.selection.clear(); next.selection.forEach(key => selection.selection.add(key)); selection.anchor = next.anchor; selection.range_base = next.range_base; repaint_selection()
                if (!event.ctrlKey && !event.metaKey && !event.shiftKey) open(entry)
            })
            button.addEventListener("dragstart", event => {
                if (!event.dataTransfer) return
                if (!selection.selection.has(key)) { selection.selection.clear(); selection.selection.add(key); repaint_selection() }
                event.dataTransfer.setData("application/x-jazu-collection", JSON.stringify({ window: item.id, keys: [...selection.selection] })); event.dataTransfer.effectAllowed = "copyMove"
                const entries = selected_entries(all(), selection.selection)
                if (!entries.some(is_directory)) for (const file of entries) {
                    try { event.dataTransfer.items.add(new File([file.file], entry_name(file), { type: file.mime })) } catch { /* the collection payload remains available */ }
                }
            })
        }
        repaint_selection(); update_state()
    }
    const actions = bind_collection_actions(item, body, status, {
        entries: all, selected: selection.selection,
        rename: (entry, name) => { rename_entry(item, all(), entry, name); changed(item) },
        remove: keys => { delete_entries(item, all(), keys); selection.selection.clear(); changed(item) },
        append: entries => { append(item, entries); changed(item) },
        refresh: repaint_selection, upload: () => input.click(),
    }, signal)
    if (!parent && state.desk?.dataset.workflow === "development") {
        const folder = document.createElement("input"), choose = document.createElement("label"), create = document.createElement("button")
        folder.type = "file"; folder.multiple = true; folder.setAttribute("webkitdirectory", ""); folder.setAttribute("aria-label", text("program_upload_folder"))
        choose.className = "desk_collection_upload"; choose.append(document.createTextNode(text("program_upload_folder")), folder)
        folder.addEventListener("change", () => { void add_imports(item, imports_from_files(Array.from(folder.files ?? []), true)).catch(report); folder.value = "" }, { signal })
        create.type = "button"; create.textContent = text("files_new_file"); create.addEventListener("click", actions.create_file, { signal }); controls.append(choose, create)
    }
    body.addEventListener("click", event => { if (event.target === grid || event.target === body) { selection.selection.clear(); repaint_selection(); body.focus() } }, { signal })
    body.addEventListener("dragover", event => { if (event.dataTransfer?.types.includes("application/x-jazu-collection")) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "copy" } }, { signal })
    body.addEventListener("drop", event => {
        if (!event.dataTransfer?.types.includes("application/x-jazu-collection")) return
        event.preventDefault(); event.stopPropagation()
        item.el.classList.remove("is_drop")
        try {
            const data = JSON.parse(event.dataTransfer.getData("application/x-jazu-collection")), source = state.windows.find(window => window.id === data.window)
            if (!source || !Array.isArray(data.keys) || !data.keys.every((key: unknown) => typeof key === "string")) return
            const entries = selected_entries(collection_entries(source), new Set<string>(data.keys)), roots = entries.filter(entry => data.keys.includes(entry_key(entry))).map(entry => entry.name)
            append(item, entries.map(entry => { const root = roots.find(root => entry.name === root || entry.name.startsWith(root + "/"))!; return { ...entry, name: root.split("/").at(-1)! + entry.name.slice(root.length) } })); changed(item)
        } catch (error) { report(error) }
    }, { signal })
    current.listeners.add(draw)
    signal.addEventListener("abort", () => current.listeners.delete(draw), { once: true })
    draw()
    return body
}
