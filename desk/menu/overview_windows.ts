/** Overview slots mount the existing desk viewers. Cached bytes support synchronous beforeprint without executing code. */
import { state, new_window, close_window, type desk_window } from "../index.ts"
import { open_source, load_file, render_window, fail_window } from "../window/index.ts"
import { latest_bytes, subscribe_edits, is_dirty } from "../plugin/flow.ts"
import { local_program } from "../window/development/session.ts"
import type { Content_Block } from "../../shared/content/editor.ts"
import type { xml_node } from "../../shared/content/xml.ts"
import type { Window_Snapshot } from "../../shared/research/window.ts"
export function overview_windows() {
    const mounted = new Map<string, { item: desk_window, attrs: string, text?: string, ready?: Promise<void>, off(): void }>()
    const snapshot = (id: string, _window?: xml_node): Window_Snapshot | undefined => {
        const current = mounted.get(id); if (!current) return undefined
        const item = current.item, bytes = latest_bytes(item)
        if (item.el.querySelector('.desk_program')) {
            const display = item.el.querySelector<HTMLElement>('.desk_program_display:not([hidden])')
            if (display) {
                const image = display.querySelector<HTMLImageElement>('img')
                return image ? { mime: item.mime, image: image.currentSrc || image.src, code: false } : { mime: "text/plain", text: display.textContent || "", code: false }
            }
            const session = local_program(item), run = session.store.runs(session.key).at(-1)
            const entries = session.store.get(session.key).filter(entry => entry.run_id === run?.id)
            const text = entries.length || run?.phase === "success" ? entries.map(entry => entry.text).join("") : session.initial_output
            return { mime: "text/plain", text: text ?? "", code: false }
        }
        const code = item.mode === "edit" || !item.parent && /(?:python|javascript|typescript|x-c|rust)/.test(item.mime)
        const terminal = item.el.querySelector<HTMLElement>('.desk_program_run[open] .xterm-rows, .desk_wbox_body_shell .xterm-rows, .xterm-rows')
        if (terminal) return { mime: "text/plain", text: [...terminal.children].map(row => row.textContent || "").join("\n"), code: false }
        const image = item.el.querySelector<HTMLImageElement>('.desk_wbox_body img')
        if (image) return { mime: item.mime, image: image.currentSrc || image.src, code: false }
        const field = item.el.querySelector<HTMLTextAreaElement>('textarea.desk_wbox_body_text_input, textarea.desk_program_source')
        const text = field?.value ?? (bytes && /^(?:text\/|application\/(?:json|javascript))/.test(item.mime) ? new TextDecoder().decode(bytes) : current.text)
        return text !== undefined ? { mime: item.mime, text, code } : undefined
    }
    const mount = (host: HTMLElement, resource_paths: Record<string, string> = {}, changed = () => {}) => {
        const slots = [...host.querySelectorAll<HTMLElement>("[data-overview-slot]")]
        const wanted = new Set(slots.map(slot => slot.dataset.overviewSlot!))
        for (const [id, entry] of mounted) if (!wanted.has(id)) { entry.off(); close_window(entry.item); mounted.delete(id) }
        const by_index = new Map<number, desk_window>()
        for (const slot of slots.sort((a, b) => Number(a.dataset.windowIndex) - Number(b.dataset.windowIndex))) {
            const id = slot.dataset.overviewSlot!, attrs = JSON.parse(slot.dataset.windowAttrs || "{}") as Record<string, string>
            if (attrs.path && resource_paths[attrs.path]) attrs.path = resource_paths[attrs.path]
            const parent = attrs.split ? by_index.get(Number(attrs.split) - 1) || null : null
            const identity = JSON.stringify([attrs.path, attrs.type, attrs.data, attrs.mode, attrs.edit, attrs.split, attrs.output, attrs.autorun])
            let cached = mounted.get(id)
            if (cached && (cached.attrs !== identity || cached.item.parent !== parent)) { cached.off(); close_window(cached.item); mounted.delete(id); cached = undefined }
            if (!cached) {
                const template = state.desk?.querySelector<HTMLTemplateElement>("#desk_window_template")
                if (!template) continue
                const element = slot.querySelector<HTMLElement>(":scope > .desk_wbox") || template.content.firstElementChild!.cloneNode(true) as HTMLElement
                element.dataset.overviewWindow = id; element.dataset.overviewHead = attrs.head || "true"; slot.replaceChildren(element)
                if (attrs.output !== undefined) element.dataset.programOutput = attrs.output
                element.dataset.programAutorun = attrs.autorun || "save"
                if (attrs.output !== undefined && !element.querySelector(".desk_program_initial")) {
                    const initial = document.createElement("pre"); initial.className = "desk_program_initial"; initial.setAttribute("role", "log"); initial.textContent = attrs.output; element.append(initial)
                }
                const item = new_window(element, parent); if (!item) continue
                item.tab.hidden = true; item.preset = true
                item.mode = attrs.mode === "read" ? "view" : attrs.mode || (attrs.edit === "true" ? "edit" : "view")
                item.mime = attrs.type || ""; item.name = attrs.name || attrs.id || ""
                if (parent) item.picks = { own: !!attrs.path || attrs.data !== undefined, mime: !!attrs.type, mode: true }
                cached = { item, attrs: identity, text: attrs.data, off: () => {} }; mounted.set(id, cached)
                const entry = cached
                let stop_program = () => {}
                const stop_edits = subscribe_edits(item, changed)
                entry.off = () => { stop_edits(); stop_program() }
                const ready = () => {
                    if (!mounted.has(id) || mounted.get(id) !== entry) return
                    if (attrs.type) item.mime = attrs.type
                    item.mode = attrs.mode === "read" ? "view" : attrs.mode || (attrs.edit === "true" ? "edit" : "view")
                    render_window(item)
                    if (item.el.querySelector('.desk_program')) {
                        const session = local_program(item)
                        stop_program(); stop_program = session.subscribe(changed)
                    }
                    if (item.file && /^(?:text\/|application\/(?:json|javascript))/.test(item.mime)) void item.file.text().then(text => { if (mounted.get(id) === entry) entry.text = text })
                }
                const parent_ready = parent && [...mounted.values()].find(entry => entry.item === parent)?.ready
                entry.ready = (async () => {
                    if (parent_ready) await parent_ready
                    if (mounted.get(id) !== entry) return
                    if (attrs.data !== undefined) await load_file(item, new Blob([attrs.data], { type: attrs.type || "text/plain" }), attrs.name || id, "", () => mounted.get(id) === entry)
                    else if (attrs.path) await open_source(item, attrs.path)
                    ready()
                })().catch(error => { if (mounted.get(id) === entry) fail_window(item, attrs.path || "", String(error)) })
            } else slot.replaceChildren(cached.item.el)
            cached.item.el.dataset.overviewHead = attrs.head || "true"; cached.item.el.hidden = false
            by_index.set(Number(slot.dataset.windowIndex), cached.item)
            slot.parentElement?.classList.contains("research_window_block") && slot.parentElement.setAttribute("data-window-mounted", "")
        }
    }
    function capture(blocks: Content_Block[]): Content_Block[] {
        return blocks.map(block => {
            const copy = { ...block, attrs: { ...block.attrs }, children: capture(block.children) }
            if (block.tag !== "window") return copy
            const entry = mounted.get(block.attrs.id)
            if (!entry) return copy
            const item = entry.item
            if (item.mode === "edit") {
                const bytes = latest_bytes(item)
                const text = bytes ? new TextDecoder().decode(bytes) : undefined
                if (text !== undefined && (is_dirty(item) || text !== entry.text)) { copy.attrs.data = text; delete copy.attrs.path }
            }
            if (item.el.querySelector('.desk_program')) {
                const session = local_program(item), run = session.store.runs(session.key).at(-1)
                if (block.attrs.autorun !== undefined || !session.auto) copy.attrs.autorun = session.auto ? "save" : "manual"
                if (run?.phase === "success") copy.attrs.output = session.store.get(session.key).filter(entry => entry.run_id === run.id).map(entry => entry.text).join("")
            }
            return copy
        })
    }
    return { mount, snapshot, capture, dispose() { for (const entry of [...mounted.values()].reverse()) { entry.off(); close_window(entry.item) }; mounted.clear() } }
}
