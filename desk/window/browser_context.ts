/* Browser menus reuse the folder viewer's theme, placement and keyboard conventions. Commands carry only native-issued tokens. */
import { text } from "../index.ts"
import type { Browser_Context, Browser_Context_Action } from "../../shared/host/views.ts"

export function browser_context(context: Browser_Context, run: (action: Browser_Context_Action) => void, signal: AbortSignal): () => void {
    document.dispatchEvent(new Event("jazu:folder:context-open"))
    const menu = document.createElement("div"); menu.className = "desk_folder_context"; menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", text("browser_context_menu"))
    let ended = false
    const close = () => { if (ended) return; ended = true; menu.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", key); document.removeEventListener("jazu:folder:context-open", close); signal.removeEventListener("abort", close); run("dismiss") }
    const action = (command: Browser_Context_Action, label: string, enabled = true) => {
        const button = document.createElement("button"); button.type = "button"; button.setAttribute("role", "menuitem"); button.textContent = text(label); button.disabled = !enabled
        button.addEventListener("click", () => { run(command); close() }); menu.append(button)
    }
    action("back", "previous", context.back); action("forward", "forward", context.forward); action("reload", "browser_reload")
    action("copy", "files_copy", context.copy); if (context.editable) { action("cut", "files_cut", context.cut); action("paste", "files_paste", context.paste); action("selectAll", "browser_select_all") }
    if (context.link) { action("open_link", "browser_open_link"); action("copy_link", "browser_copy_link") }
    if (context.media || context.link) action("download", "browser_download")
    const outside = (event: Event) => { if (!menu.contains(event.target as Node)) close() }
    const key = (event: KeyboardEvent) => {
        if (event.key === "Escape" || event.key === "Tab") { close(); return }
        const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button:enabled")], at = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next = event.key === "ArrowDown" ? (at + 1) % buttons.length : event.key === "ArrowUp" ? (at + buttons.length - 1) % buttons.length : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : -1
        if (next >= 0) { event.preventDefault(); buttons[next]?.focus() }
    }
    document.body.append(menu); menu.style.left = `${Math.max(8, Math.min(context.x, innerWidth - menu.offsetWidth - 8))}px`; menu.style.top = `${Math.max(8, Math.min(context.y, innerHeight - menu.offsetHeight - 8))}px`
    document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", key); document.addEventListener("jazu:folder:context-open", close); signal.addEventListener("abort", close, { once: true }); menu.querySelector<HTMLButtonElement>("button:enabled")?.focus()
    return close
}
