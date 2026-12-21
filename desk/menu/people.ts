/** Existing owner grants authorize the private account/contact list. */
import { get_auth } from "../work/sign.ts"
import { work_api } from "../work/session.ts"
import { state, text, new_window, focus_window } from "../index.ts"
import { open_source } from "../window/index.ts"

export function init_people(desk: HTMLElement): () => void {
    const abort = new AbortController(), signal = abort.signal, side = desk.querySelector(".desk_side")!, tabs = side.querySelector(".desk_side_tabs_ul")!
    const li = document.createElement("li"), toggle = document.createElement("details"), summary = document.createElement("summary"), panel = document.createElement("div")
    toggle.className = "desk_side_tabs_drop"; toggle.name = "desk_side_tab"; toggle.dataset.path = "desk:people"
    const icon = document.createElement("span"), label = document.createElement("span"), svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path")
    icon.className = "desk_menu_tab_icon"; icon.setAttribute("aria-hidden", "true")
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "1em"); svg.setAttribute("height", "1em"); svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "2")
    path.setAttribute("d", "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z")
    svg.append(path); icon.append(svg); label.className = "desk_menu_tab_name"; label.textContent = text("site_people"); summary.append(icon, label); toggle.append(summary); li.append(toggle); li.hidden = true; tabs.append(li)
    panel.className = "desk_side_page"; panel.dataset.path = "desk:people"; panel.dataset.menuName = "People"; panel.hidden = true; side.append(panel)
    let revision = 0
    const auth = async () => {
        const mine = ++revision
        const value = await get_auth()
        if (signal.aborted || mine !== revision) return
        panel.dataset.authorized = String(value.user?.role === "owner" && !value.user.step_up)
        if (panel.dataset.authorized !== "true") { panel.replaceChildren(); toggle.open = false }
        document.dispatchEvent(new Event("jazu:desk:change"))
    }
    const load = async () => {
        if (!toggle.open || panel.dataset.authorized !== "true") return
        const auth = await get_auth(); let next: string | null = null
        const list = document.createElement("div")
        do {
            const result = await work_api(`/api/_/work/rooms${next ? `?before=${encodeURIComponent(next)}` : ""}`, auth.csrf, undefined, signal)
            for (const person of result.rooms || []) {
                if (person.guest_id !== null) continue
                const entry = document.createElement("article"), button = document.createElement("button")
                entry.className = "desk_side_item"; button.type = "button"; button.textContent = person.name || person.email
                button.addEventListener("click", () => { const path = `im:${person.email}`, item = state.windows.find(item => item.path === path) || new_window(); if (item) { focus_window(item); void open_source(item, path) } })
                entry.append(button); list.append(entry)
            }
            next = result.next
        } while (next && !signal.aborted)
        if (!signal.aborted && panel.dataset.authorized === "true") { if (!list.children.length) list.textContent = text("site_no_contacts"); panel.replaceChildren(list) }
    }
    const report = (error: unknown) => { if (!signal.aborted) panel.textContent = error instanceof Error ? error.message : text("site_people_unavailable") }
    toggle.addEventListener("toggle", () => { void load().catch(report) }, { signal })
    document.addEventListener("jazu:auth", () => { void auth().catch(() => {}) }, { signal }); void auth().catch(() => {})
    return () => { abort.abort(); li.remove(); panel.remove() }
}
