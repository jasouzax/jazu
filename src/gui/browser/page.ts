/* Sandboxed browser preload. Internal pages use records IPC. Ordinary pages receive only a standard synchronous dialog
 * adapter: the source renderer waits while the separate trusted desk renderer presents its dialog. No host API is exported. */
import { ipcRenderer, contextBridge } from "electron"
import { parse_browser_page } from "../../../shared/browser/page_url.ts"
import { browser_page_element } from "../../../desk/window/browser_page.ts"
import type { Browser_Data } from "../../../shared/browser/data.ts"

contextBridge.exposeInMainWorld("__jazu_browser_dialog", (kind: string, message?: unknown, initial?: unknown) => ipcRenderer.sendSync("jazu-browser-dialog", { kind, message: message === undefined ? "" : String(message).slice(0, 16384), initial: initial === undefined ? "" : String(initial).slice(0, 16384) }))
contextBridge.executeInMainWorld({ func: () => {
    const ask = (window as any).__jazu_browser_dialog
    window.alert = message => { ask("alert", message) }
    window.confirm = message => ask("confirm", message) === true
    window.prompt = (message, initial) => ask("prompt", message, initial)
} })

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
