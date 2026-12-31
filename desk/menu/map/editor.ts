/** Canvas map footer controls. Workspace owns documents, history and persistence; this module owns their presentation. */
import { text } from "../../index.ts"
import { mount_footer_editor, footer_group, footer_badge } from "../../site/footer.ts"
export function map_editor(actions: Record<"edit" | "undo" | "redo" | "cancel" | "preview" | "save", () => void>) {
    const host = document.createElement("div"); host.className = "desk_map_footer"; host.hidden = true
    const buttons = Object.fromEntries(Object.entries(actions).map(([name, run]) => {
        const button = document.createElement("button"); button.type = "button"; button.dataset.mapAction = name
        const labels: Record<string, string> = { edit: "mode_edit", undo: "note_undo", redo: "note_redo", cancel: "site_cancel", preview: "site_overview_preview", save: "site_save" }
        button.textContent = text(labels[name]); button.ariaLabel = text(name === "edit" ? "map_edit" : labels[name]); button.addEventListener("click", run)
        return [name, button]
    })) as Record<keyof typeof actions, HTMLButtonElement>
    let editing: boolean | undefined
    return {
        update(value: { visible: boolean, editing: boolean, preview: boolean, readonly: boolean, loaded: boolean, busy: boolean, changes: number, undo: boolean, redo: boolean }) {
            host.hidden = !value.visible; mount_footer_editor(host)
            if (editing !== value.editing) { editing = value.editing; host.dataset.editing = String(editing); host.replaceChildren(...(editing ? [footer_group(buttons.undo, buttons.redo), footer_group(buttons.cancel, buttons.preview, buttons.save)] : [buttons.edit])) }
            buttons.edit.disabled = !value.loaded || value.readonly
            buttons.undo.disabled = value.busy || !value.undo; buttons.redo.disabled = value.busy || !value.redo
            buttons.cancel.disabled = buttons.preview.disabled = value.busy
            buttons.preview.setAttribute("aria-pressed", String(value.preview))
            buttons.save.disabled = value.busy || value.readonly || value.changes === 0; buttons.save.setAttribute("aria-busy", String(value.busy)); footer_badge(buttons.save, value.changes)
        },
        dispose() { host.remove() },
    }
}
