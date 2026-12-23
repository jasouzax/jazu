/*
 * The browser's own pages (browser:///) shown in an auto-site window.
 *
 * The index links to history, downloads and extensions. Each of those pages reads its records from the computer's browser;
 * that connection is the next step, so for now they show their title and say so.
 */
import { browser_index_links, type browser_page_target } from "../../shared/browser/page_url.ts"

const titles: Record<browser_page_target, string> = { index: "Browser pages", history: "History", downloads: "Downloads", extensions: "Extensions" }

export function browser_page_element(page: browser_page_target, open: (url: string) => void): HTMLElement {
    const root = document.createElement("div")
    root.className = "server_browser_page"
    const title = document.createElement("h2")
    title.textContent = titles[page]
    root.append(title)
    if (page === "index") {
        const list = document.createElement("ul")
        for (const link of browser_index_links()) {
            const item = document.createElement("li")
            const button = document.createElement("button")
            button.type = "button"
            button.textContent = `${titles[link.name]}: ${link.url}`
            button.addEventListener("click", () => open(link.url))
            item.append(button)
            list.append(item)
        }
        root.append(list)
        return root
    }
    const note = document.createElement("p")
    note.textContent = `The ${titles[page].toLowerCase()} of this browser are read from its records. Showing them here is the next step, so this page is empty for now.`
    const back = document.createElement("button")
    back.type = "button"
    back.textContent = "Browser pages"
    back.addEventListener("click", () => open("browser:///"))
    root.append(note, back)
    return root
}
