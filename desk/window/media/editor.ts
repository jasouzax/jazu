/** Non-destructive drafts; existing converters own export and source-scoped history survives redraws. */
import { new_window, focus_window, text, type desk_window } from "../../index.ts"
import { set_mime } from "../../action/resource.ts"
import { converters } from "../../conversion/index.ts"
import { route, type Options } from "../../conversion/graph.ts"
import { append_settings } from "../../menu/fields.ts"
import { visual_editor } from "./visual.ts"
import { waveform_editor } from "./waveform.ts"
export type Media_Draft = { read: () => Options, update: (values: Options, commit?: boolean) => void, subscribe: (paint: () => void) => void }
type History = { source: Blob, entries: Options[], cursor: number, draft: Options, applied?: Options }
const histories = new WeakMap<desk_window, History>()
export function media_editor(item: desk_window, preview: HTMLElement, signal: AbortSignal): HTMLElement {
    const root = document.createElement("div"), form = document.createElement("form"), workspace = document.createElement("div")
    root.className = "desk_media_editor"; workspace.className = "desk_media_workspace"; form.setAttribute("aria-label", text("media_editor"))
    const original = item.parent && !item.picks.own ? item.parent : item, source = original.file
    const path = route(converters, original.mime, item.mime)
    const fields = new Map(path?.flatMap(edge => edge.fields ?? []).map(field => [field.key, field]))
    const defaults = Object.fromEntries([...fields.values()].map(field => [field.key, field.value]))
    const initial = Object.fromEntries([...fields.values()].map(field => [field.key, item.conversion?.[field.key] ?? field.value]))
    let history = histories.get(item)
    if (!history || history.source !== source) {
        history = { source: source!, entries: [{ ...initial }], cursor: 0, draft: initial, applied: item.conversion }; histories.set(item, history)
    } else if (history.applied !== item.conversion) {
        history.applied = item.conversion
        const previous = history.draft
        // Options-menu edits are authoritative too; retain them in the same source's undo history.
        if (Object.keys(initial).some(key => initial[key] !== previous[key])) {
            history.entries.splice(history.cursor + 1); history.entries.push({ ...initial })
            if (history.entries.length > 50) history.entries.shift()
            history.cursor = history.entries.length - 1; history.draft = initial
        }
    }
    const saved = history, paints = new Set<() => void>()
    append_settings(form, [...fields.values()], saved.draft)
    const controls = document.createElement("div"); controls.className = "desk_media_tools"
    const button = (key: string, action: () => void): HTMLButtonElement => {
        const node = document.createElement("button"); node.type = "button"; node.textContent = text(key)
        node.addEventListener("click", action, { signal }); controls.append(node); return node
    }
    const read = (): Options => Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value)]))
    const paint = (): void => { undo.disabled = saved.cursor === 0; redo.disabled = saved.cursor === saved.entries.length - 1; for (const draw of paints) draw() }
    const commit = (): void => {
        saved.draft = read()
        if (Object.keys(defaults).some(key => saved.draft[key] !== saved.entries[saved.cursor][key])) {
            saved.entries.splice(saved.cursor + 1); saved.entries.push({ ...saved.draft })
            if (saved.entries.length > 50) saved.entries.shift()
            saved.cursor = saved.entries.length - 1
        }
        paint()
    }
    const restore = (values: Options): void => {
        for (const input of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[name]")) input.value = values[input.name] ?? defaults[input.name] ?? ""
        saved.draft = read(); paint()
    }
    const undo = button("media_undo", () => restore(saved.entries[--saved.cursor]))
    const redo = button("media_redo", () => restore(saved.entries[++saved.cursor]))
    button("media_reset", () => { restore(defaults); commit() })
    const draft: Media_Draft = {
        read,
        update(values, finish = true) {
            for (const [key, value] of Object.entries(values)) {
                const input = form.elements.namedItem(key)
                if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement) input.value = value
            }
            saved.draft = read(); if (finish) commit(); else paint()
        },
        subscribe(draw) { paints.add(draw) },
    }
    form.addEventListener("input", () => { saved.draft = read(); paint() }, { signal })
    form.addEventListener("change", commit, { signal })
    const apply = document.createElement("button"); apply.type = "submit"; apply.textContent = text("media_apply"); apply.disabled = !path?.length
    apply.className = "desk_settings_apply"; form.prepend(controls); form.append(apply)
    form.addEventListener("submit", event => {
        event.preventDefault(); commit()
        const target = item.parent && !item.picks.own ? item : new_window(undefined, item)
        if (!target) return
        target.mode = "edit"; target.picks.own = false
        target.conversion = { ...read(), _run: crypto.randomUUID() }
        if (target === item) saved.applied = target.conversion
        set_mime(target, item.mime); focus_window(target)
    }, { signal })
    if (source && item.mime.startsWith("image/") && fields.has("image_crop")) workspace.append(visual_editor(source, item.mime, draft, signal))
    workspace.append(preview)
    if (source && /^(audio|video)\//.test(item.mime)) workspace.append(waveform_editor(item, source, draft, signal))
    root.append(form, workspace); paint(); return root
}
