/** Overview slots mount the existing desk viewers. Cached bytes support synchronous beforeprint without executing code. */
import { state, new_window, close_window, type desk_window } from "../index.ts"
import { open_source, load_file, render_window } from "../window/index.ts"
import { latest_bytes } from "../plugin/flow.ts"
import type { xml_node } from "../../shared/content/xml.ts"
import type { Window_Snapshot } from "../../shared/research/window.ts"
export function overview_windows() {
    const mounted = new Map<string, { item: desk_window, attrs: string, text?: string }>()
    const snapshot = (id: string, _window: xml_node): Window_Snapshot | undefined => {
        const current = mounted.get(id); if (!current) return undefined
        const item = current.item, bytes = latest_bytes(item)
        const code = item.mode === "edit" || !item.parent && /(?:python|javascript|typescript|x-c|rust)/.test(item.mime)
        const terminal = item.el.querySelector<HTMLElement>('.desk_program_run[open] .xterm-rows, .desk_wbox_body_shell .xterm-rows, .xterm-rows')
        if (terminal) return { mime: "text/plain", text: [...terminal.children].map(row => row.textContent || "").join("\n"), code: false }
        const image = item.el.querySelector<HTMLImageElement>('.desk_wbox_body img')
        if (image) return { mime: item.mime, image: image.currentSrc || image.src, code: false }
        // An idle output view has no output yet; inherited source bytes are not its displayed result.
        const program = item.el.querySelector<HTMLElement>('.desk_program')
        if (program) return { mime: "text/plain", text: program.querySelector<HTMLElement>('.desk_program_display:not([hidden])')?.textContent || "", code: false }
        const field = item.el.querySelector<HTMLTextAreaElement>('textarea.desk_wbox_body_text_input, textarea.desk_program_source')
        const text = field?.value ?? (bytes && /^(?:text\/|application\/(?:json|javascript))/.test(item.mime) ? new TextDecoder().decode(bytes) : current.text)
        return text !== undefined ? { mime: item.mime, text, code } : undefined
    }
    const mount = (host: HTMLElement, resource_paths: Record<string, string> = {}) => {
        const slots = [...host.querySelectorAll<HTMLElement>("[data-overview-slot]")]
        const wanted = new Set(slots.map(slot => slot.dataset.overviewSlot!))
        for (const [id, entry] of mounted) if (!wanted.has(id)) { close_window(entry.item); mounted.delete(id) }
        const by_index = new Map<number, desk_window>()
        for (const slot of slots.sort((a, b) => Number(a.dataset.windowIndex) - Number(b.dataset.windowIndex))) {
            const id = slot.dataset.overviewSlot!, attrs = JSON.parse(slot.dataset.windowAttrs || "{}") as Record<string, string>
            if (attrs.path && resource_paths[attrs.path]) attrs.path = resource_paths[attrs.path]
            const identity = JSON.stringify([attrs.path, attrs.type, attrs.data, attrs.mode, attrs.edit, attrs.split])
            let cached = mounted.get(id)
            if (cached && cached.attrs !== identity) { close_window(cached.item); mounted.delete(id); cached = undefined }
            if (!cached) {
                const template = state.desk?.querySelector<HTMLTemplateElement>("#desk_window_template")
                if (!template) continue
                const element = template.content.firstElementChild!.cloneNode(true) as HTMLElement
                element.dataset.overviewWindow = id; element.dataset.overviewHead = attrs.head || "true"; slot.replaceChildren(element)
                const parent = attrs.split ? by_index.get(Number(attrs.split) - 1) || null : null
                const item = new_window(element, parent); if (!item) continue
                item.tab.hidden = true; item.preset = true
                item.mode = attrs.mode === "read" ? "view" : attrs.mode || (attrs.edit === "true" ? "edit" : "view")
                item.mime = attrs.type || ""; item.name = attrs.name || attrs.id || ""
                if (parent) item.picks = { own: !!attrs.path || attrs.data !== undefined, mime: !!attrs.type, mode: true }
                cached = { item, attrs: identity, text: attrs.data }; mounted.set(id, cached)
                const entry = cached
                const ready = () => {
                    if (!mounted.has(id) || mounted.get(id) !== entry) return
                    if (attrs.type) item.mime = attrs.type
                    item.mode = attrs.mode === "read" ? "view" : attrs.mode || (attrs.edit === "true" ? "edit" : "view")
                    render_window(item)
                    if (item.file && /^(?:text\/|application\/(?:json|javascript))/.test(item.mime)) void item.file.text().then(text => { if (mounted.get(id) === entry) entry.text = text })
                }
                if (attrs.path) void open_source(item, attrs.path).then(ready)
                else if (attrs.data !== undefined) void load_file(item, new Blob([attrs.data], { type: attrs.type || "text/plain" }), attrs.name || id, "", () => mounted.get(id) === entry).then(ready)
                else ready()
            } else slot.replaceChildren(cached.item.el)
            cached.item.el.dataset.overviewHead = attrs.head || "true"; cached.item.el.hidden = false
            by_index.set(Number(slot.dataset.windowIndex), cached.item)
            slot.parentElement?.classList.contains("research_window_block") && slot.parentElement.setAttribute("data-window-mounted", "")
        }
    }
    return { mount, snapshot, dispose() { for (const entry of [...mounted.values()].reverse()) close_window(entry.item); mounted.clear() } }
}
