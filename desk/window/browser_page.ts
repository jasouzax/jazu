/*
 * The browser's own pages (browser:///) shown in an auto-site window.
 *
 * The index links to history, downloads and extensions. Each of those pages loads its records through the hub
 * (browser_data.ts) and offers the changes its viewer may make. Everything is built with DOM methods: a title or URL from
 * the browser is never parsed as markup.
 */
import { browser_index_links, type browser_page_target } from "../../shared/browser/page_url.ts"
import type { Browser_Data } from "./browser_data.ts"

const titles: Record<browser_page_target, string> = { index: "Browser pages", history: "History", downloads: "Downloads", extensions: "Extensions" }

function button(label: string, action: () => void): HTMLButtonElement {
    const element = document.createElement("button")
    element.type = "button"
    element.textContent = label
    element.addEventListener("click", action)
    return element
}

export function browser_page_element(page: browser_page_target, open: (url: string) => void, data?: Browser_Data): HTMLElement {
    const root = document.createElement("div")
    root.className = "server_browser_page"
    const title = document.createElement("h2")
    title.textContent = titles[page]
    root.append(title)
    if (page === "index") {
        const list = document.createElement("ul")
        for (const link of browser_index_links()) {
            const item = document.createElement("li")
            item.append(button(`${titles[link.name]}: ${link.url}`, () => open(link.url)))
            list.append(item)
        }
        root.append(list)
        return root
    }
    const back = button("Browser pages", () => open("browser:///"))
    const status = document.createElement("p")
    const body = document.createElement("ul")
    root.append(back, status, body)
    if (!data) { status.textContent = "This page needs a connection to the computer's browser."; return root }

    const load = async (query = "") => {
        status.textContent = "Loading…"
        body.replaceChildren()
        try {
            const result = await data.read(page, query)
            if (!result.ok) { status.textContent = "You cannot see this computer's browser pages."; return }
            status.textContent = ""
            if (page === "history") render_history(result.entries, body, open, data, () => load(query))
            if (page === "downloads") render_downloads(result.entries, body, data, () => load(query))
            if (page === "extensions") render_extensions(result.entries, body, data, () => load(query))
            if (!body.children.length) status.textContent = `No ${titles[page].toLowerCase()} yet.`
        } catch (error) {
            status.textContent = error instanceof Error ? error.message : "The records could not be loaded."
        }
    }
    if (page === "history") {
        const search = document.createElement("input")
        search.type = "search"
        search.setAttribute("aria-label", "Search history")
        search.placeholder = "Search history"
        search.addEventListener("change", () => void load(search.value))
        root.insertBefore(search, status)
    }
    void load()
    return root
}

function render_history(entries: { id: string, url: string, title: string, visited: number }[], body: HTMLElement, open: (url: string) => void, data: Browser_Data, reload: () => Promise<void>): void {
    for (const entry of entries) {
        const row = document.createElement("li")
        const text = document.createElement("span")
        text.textContent = `${entry.title || entry.url} — ${new Date(entry.visited).toLocaleString()}`
        row.append(text, button("Open", () => open(entry.url)), button("Remove", () => void data.change({ kind: "history_remove", id: entry.id }).then(reload)))
        body.append(row)
    }
}

function render_downloads(entries: { id: string, filename: string, url: string, state: string }[], body: HTMLElement, data: Browser_Data, reload: () => Promise<void>): void {
    for (const entry of entries) {
        const row = document.createElement("li")
        const text = document.createElement("span")
        text.textContent = `${entry.filename} (${entry.state}) — ${entry.url}`
        row.append(text, button("Remove", () => void data.change({ kind: "download_remove", id: entry.id }).then(reload)))
        body.append(row)
    }
}

function render_extensions(entries: { id: string, name: string, version: string, enabled: boolean }[], body: HTMLElement, data: Browser_Data, reload: () => Promise<void>): void {
    for (const entry of entries) {
        const row = document.createElement("li")
        const text = document.createElement("span")
        text.textContent = `${entry.name} ${entry.version}`
        const toggle = document.createElement("input")
        toggle.type = "checkbox"
        toggle.checked = entry.enabled
        toggle.setAttribute("aria-label", `Enabled: ${entry.name}`)
        toggle.addEventListener("change", () => void data.change({ kind: "extension_enabled", id: entry.id, enabled: toggle.checked }).then(reload))
        row.append(text, toggle, button("Remove", () => void data.change({ kind: "extension_remove", id: entry.id }).then(reload)))
        body.append(row)
    }
}
