/* Sandboxed internal-page preload. Web pages receive no exported API and perform no browser IPC. */
import { ipcRenderer } from "electron"
import { parse_browser_page } from "../../../shared/browser/page_url.ts"
import { browser_page_element } from "../../../desk/window/browser_page.ts"
import type { Browser_Data } from "../../../shared/browser/data.ts"

window.addEventListener("DOMContentLoaded", () => {
    const target = parse_browser_page(location.href)
    if (!target) return
    const data: Browser_Data = {
        read: (page, query) => ipcRenderer.invoke("jazu-browser-page", { op: "browser_read", page, query }),
        change: change => ipcRenderer.invoke("jazu-browser-page", { op: "browser_change", change }),
        install: () => ipcRenderer.invoke("jazu-browser-page", { op: "browser_install" }),
    }
    document.querySelector("main")!.append(browser_page_element(target.page, url => { location.href = url }, data, target.query))
})
