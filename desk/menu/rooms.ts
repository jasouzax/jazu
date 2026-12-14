import { state, text, new_window, focus_window } from "../index.ts"
import { open_source } from "../window/index.ts"
import { init_room_list } from "../window/messages.ts"

export function init_rooms(desk: HTMLElement): () => void {
    const abort = new AbortController(), signal = abort.signal
    const panel = [...desk.querySelectorAll<HTMLElement>(".desk_side_page")].find(page => page.dataset.path?.startsWith("im:"))
    const toggle = [...desk.querySelectorAll<HTMLDetailsElement>(".desk_side_tabs_drop")].find(tab => tab.dataset.path === panel?.dataset.path)
    if (!panel || !toggle) return () => {}
    const button = document.createElement("button"); button.type = "button"; button.textContent = text("site_message_owner")
    button.addEventListener("click", () => {
        const path = panel.dataset.path!, existing = state.windows.find(item => item.path === path)
        const item = existing || new_window()
        if (item) { focus_window(item); if (!existing) void open_source(item, path) }
    }, { signal })
    const entry = document.createElement("article"), head = document.createElement("div"), name = document.createElement("h3")
    entry.className = "desk_side_item"; entry.dataset.path = panel.dataset.path; head.className = "desk_side_item_head"; name.className = "desk_side_item_name"; name.append(button); head.append(name); entry.append(head); panel.prepend(entry)
    const sync = () => { if (toggle.open) void init_room_list().catch(() => {}) }
    document.addEventListener("jazu:site-selected", () => { button.textContent = text("site_message_owner") }, { signal })
    toggle.addEventListener("toggle", sync, { signal }); document.addEventListener("jazu:auth", sync, { signal })
    return () => { abort.abort(); entry.remove() }
}
