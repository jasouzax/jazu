/* Markdown editing beside a live preview, using the same safe renderer as the website. */
import { markdown_nodes } from "../../shared/markdown.ts"
import { to_dom } from "../../shared/vnode/vnode.tsx"
import { confirm_box } from "./cms_fields.ts"
import type { Editor_Client } from "./upload.ts"

export function markdown_pane(area: HTMLTextAreaElement, label: string): HTMLElement {
    const pane = document.createElement("div"), view = document.createElement("div")
    pane.className = "cms_markdown"; view.className = "cms_preview"; view.setAttribute("role", "region"); view.setAttribute("aria-label", label)
    const draw = () => view.replaceChildren(to_dom(markdown_nodes(area.value)))
    area.addEventListener("input", draw); draw()
    pane.append(area, view)
    return pane
}

/** Edits one Markdown file over the entry form, so unsaved fields stay as they are. */
export async function markdown_dialog(command: Editor_Client, file: string, t: (key: string) => string): Promise<void> {
    const send = (input: object) => command({ path: "/", lang: "en", ...input } as Parameters<Editor_Client>[0])
    const source = await send({ action: "file_read", file }) as { revision: string, text?: string }
    if (source.text === undefined) throw new Error(t("binary"))
    const dialog = document.createElement("dialog"), head = document.createElement("header"), title = document.createElement("strong"), status = document.createElement("p")
    const area = document.createElement("textarea"), save = document.createElement("button"), close = document.createElement("button")
    dialog.className = "cms_dialog cms_text_dialog"; title.textContent = file; status.setAttribute("role", "status"); status.textContent = t("text_note")
    area.className = "cms_source"; area.value = source.text; area.setAttribute("aria-label", file)
    save.type = close.type = "button"; save.textContent = t("save"); close.textContent = t("close")
    let revision = source.revision, saved = area.value
    const leave = async () => { if (area.value === saved || await confirm_box(t("discard"), t("ok"), t("cancel"))) dialog.remove() }
    close.addEventListener("click", () => { void leave() })
    dialog.addEventListener("cancel", event => { event.preventDefault(); void leave() })
    dialog.addEventListener("keydown", event => event.stopPropagation())
    save.addEventListener("click", () => {
        const text = area.value
        save.disabled = true; status.textContent = t("working")
        void send({ action: "file_write", file, revision, text })
            .then(async () => { revision = (await send({ action: "file_read", file }) as { revision: string }).revision; saved = text; status.textContent = t("file_saved") })
            .catch(error => { status.textContent = (error as Error).message })
            .finally(() => { save.disabled = false })
    })
    head.append(title, save, close); dialog.append(head, status, markdown_pane(area, t("preview_pane")))
    document.body.append(dialog); dialog.showModal(); area.focus()
}
