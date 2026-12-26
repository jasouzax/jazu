/* Internal browser pages render untrusted records as text. Reads and mutations belong to the supplied compute-bound client.
 * A newer search or a disposed window cannot be replaced by an older response; failures remain visible and retryable. */
import { browser_index_links, type browser_page_target } from "../../shared/browser/page_url.ts"
import { browser_page_text } from "../../shared/browser/text.ts"
import type { Browser_Data, Browser_Change } from "../../shared/browser/data.ts"

export function browser_page_element(page: browser_page_target, open: (url: string) => void, data?: Browser_Data, query = "", signal?: AbortSignal): HTMLElement {
    const labels = browser_page_text(document.documentElement.lang || navigator.language)
    const root = document.createElement("div")
    root.className = "server_browser_page"
    const title = document.createElement("h2")
    title.textContent = labels[page]
    root.append(title)
    const button = (label: string, action: () => void) => {
        const element = document.createElement("button")
        element.type = "button"; element.textContent = label
        element.addEventListener("click", action)
        return element
    }
    if (page === "index") {
        const list = document.createElement("ul")
        for (const link of browser_index_links()) {
            const item = document.createElement("li")
            item.append(button(`${labels[link.name]}: ${link.url}`, () => open(link.url)))
            list.append(item)
        }
        root.append(list)
        return root
    }
    const status = document.createElement("p"), body = document.createElement("ul")
    status.setAttribute("role", "status")
    root.append(button(labels.index, () => open("browser:///")), status, body)
    if (!data) { status.textContent = labels.unavailable; return root }
    let revision = 0, active_query = query, changing = false
    const live = (request: number) => !signal?.aborted && request === revision
    const error_message = (error: unknown) => error instanceof Error ? error.message : labels.failed
    const run = async (action: () => Promise<void>, restore?: () => void) => {
        if (changing || signal?.aborted) return
        changing = true
        revision++
        for (const control of root.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button,input")) control.disabled = true
        try { await action(); await load(active_query) }
        catch (error) { if (!signal?.aborted) { restore?.(); status.textContent = error_message(error) } }
        finally {
            changing = false
            for (const control of root.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button,input")) control.disabled = false
        }
    }
    const change = (value: Browser_Change, restore?: () => void) => { void run(() => data.change(value), restore) }
    const load = async (search: string) => {
        active_query = search
        const request = ++revision
        status.textContent = labels.loading
        body.replaceChildren()
        try {
            const result = await data.read(page, search)
            if (!live(request)) return
            if (!result.ok) { status.textContent = labels.forbidden; return }
            if (result.page !== page) throw new Error(labels.failed)
            status.textContent = ""
            if (result.page === "history") for (const entry of result.entries) {
                const row = document.createElement("li"), text = document.createElement("span")
                text.textContent = `${entry.title || entry.url} — ${new Date(entry.visited).toLocaleString()}`
                row.append(text, button(labels.open, () => open(entry.url)), button(labels.remove, () => change({ kind: "history_remove", id: entry.id })))
                body.append(row)
            }
            if (result.page === "downloads") for (const entry of result.entries) {
                const row = document.createElement("li")
                row.append(document.createTextNode(`${entry.filename} (${entry.state}) — ${entry.url}`), button(labels.remove, () => change({ kind: "download_remove", id: entry.id })))
                body.append(row)
            }
            if (result.page === "extensions") for (const entry of result.entries) {
                const row = document.createElement("li"), toggle = document.createElement("input")
                toggle.type = "checkbox"; toggle.checked = entry.enabled
                toggle.setAttribute("aria-label", `${labels.enabled}: ${entry.name}`)
                toggle.addEventListener("change", () => change({ kind: "extension_enabled", id: entry.id, enabled: toggle.checked }, () => { toggle.checked = entry.enabled }))
                row.append(document.createTextNode(`${entry.name} ${entry.version}`), toggle, button(labels.remove, () => change({ kind: "extension_remove", id: entry.id })))
                body.append(row)
            }
            if (!body.children.length) status.textContent = labels.empty
        } catch (error) { if (live(request)) status.textContent = error_message(error) }
    }
    if (page === "history") {
        const search = document.createElement("input")
        search.type = "search"; search.maxLength = 200; search.value = query
        search.setAttribute("aria-label", labels.search); search.placeholder = labels.search
        search.addEventListener("input", () => { void load(search.value) })
        root.insertBefore(search, status)
        root.insertBefore(button(labels.clear, () => { void run(async () => { if (await (data.confirm?.(labels.confirm_clear) ?? window.confirm(labels.confirm_clear)) && !signal?.aborted) await data.change({ kind: "history_clear" }) }) }), status)
    }
    if (page === "extensions") {
        const note = document.createElement("p"); note.textContent = labels.extension_note
        root.insertBefore(note, status)
        if (data.install) root.insertBefore(button(labels.install, () => { void run(() => data.install!()) }), status)
    }
    void load(query)
    return root
}
