/*
 * file:// has no server, so fetch() and workers are blocked. The visitor can hand the page the dist folder
 * instead: "Connect to Dist" opens a folder picker, the chosen folder must be this site's dist (its
 * assets/runtime/ holds the very page runtime this page loaded, whose content-hashed file name identifies the
 * build), and from then on fetch() of any file inside the dist is answered from that folder. Manifests, payloads and the SPA then work as they do over http.
 */
import { is_file_site, site_root } from "./root.ts"

// "page.E5S6TO4N.js": the runtime's name is a hash of its content and every page of a build names it, so the same
// file inside a picked folder proves that the folder is the dist this page came from. Read while the script runs.
const runtime_script = typeof document === "undefined" ? undefined : (document.currentScript as HTMLScriptElement | null) ?? document.querySelector<HTMLScriptElement>('script[src*="/runtime/page."]')
const runtime_name = (runtime_script?.src ?? "").split(/[?#]/)[0]!.split("/").pop() ?? ""

const texts: Record<string, { connect: string, wrong: string }> = {
    en: { connect: "Connect to Dist", wrong: "That folder is not this page's dist. Pick the dist folder this site was built into." },
    ja: { connect: "Distに接続", wrong: "そのフォルダはこのページのdistではありません。このサイトのビルド先のdistフォルダを選んでください。" },
}
const text = texts[(typeof document === "undefined" ? "" : document.documentElement.lang).slice(0, 2).toLowerCase()] ?? texts.en!

type dist_window = Window & { jazu_dist?: boolean, showDirectoryPicker?: (options?: object) => Promise<FileSystemDirectoryHandle> }
type permission_handle = FileSystemDirectoryHandle & {
    queryPermission?: (options: object) => Promise<string>
    requestPermission?: (options: object) => Promise<string>
}

const files = new Map<string, File>()
let directory: FileSystemDirectoryHandle | null = null

export function dist_connected(): boolean {
    return !!(window as dist_window).jazu_dist
}

const mime_types: Record<string, string> = {
    json: "application/json", js: "text/javascript", mjs: "text/javascript", css: "text/css", html: "text/html", svg: "image/svg+xml",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", gif: "image/gif",
    woff2: "font/woff2", wasm: "application/wasm", txt: "text/plain", xml: "application/xml", mp4: "video/mp4", pdf: "application/pdf",
}

async function read(path: string): Promise<File | undefined> {
    if (directory) {
        try {
            let current = directory
            const parts = path.split("/").filter(Boolean)
            for (const part of parts.slice(0, -1)) current = await current.getDirectoryHandle(part)
            return await (await current.getFileHandle(parts[parts.length - 1]!)).getFile()
        } catch { return undefined }
    }
    return files.get(path)
}

const missing = new Set<string>()
function unavailable(reason: string): Response {
    return new Response(JSON.stringify({ error: { message: `Unavailable on file://: ${reason}` } }), { status: 503, statusText: "Unavailable on file://", headers: { "content-type": "application/json" } })
}

/*
 * Installed for every file:// page, before anything can fetch. Requests that the browser would only answer with a
 * CORS error never leave the page: files inside the dist come from the connected folder (a 503 until it is
 * connected), and everything else (the /api routes of the origin's Worker) gets a quiet 503 as well.
 */
function install_fetch(): void {
    const native = window.fetch.bind(window)
    const root = new URL(site_root())
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        let url: URL
        try { url = new URL(input instanceof Request ? input.url : String(input), location.href) } catch { return native(input, init) }
        if (url.protocol !== "file:") return native(input, init)
        if (!url.pathname.startsWith(root.pathname)) return unavailable("the API is not part of a local copy")
        if (!dist_connected()) return unavailable("connect the dist folder first")
        let path = url.pathname.slice(root.pathname.length)
        try { path = decodeURIComponent(path) } catch { /* keep the literal path */ }
        const file = await read(path)
        if (!file) {
            if (!missing.has(path)) { missing.add(path); console.warn(`[jazu] "${path}" is not in the connected dist folder`) }
            return new Response("Not found", { status: 404 })
        }
        const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase()
        return new Response(file, { status: 200, headers: { "content-type": mime_types[extension] ?? file.type ?? "application/octet-stream" } })
    }
}

async function is_this_dist(): Promise<boolean> {
    return /^page\.[\w-]+\.js$/.test(runtime_name) && !!await read(`assets/runtime/${runtime_name}`)
}

// The picked handle is remembered (Chromium) so a later visit can reconnect without choosing again.
function store(mode: "get" | "set", handle?: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle | undefined> {
    return new Promise(done => {
        try {
            const open = indexedDB.open("jazu_dist", 1)
            open.onupgradeneeded = () => open.result.createObjectStore("handles")
            open.onerror = () => done(undefined)
            open.onsuccess = () => {
                const request = mode === "set" ? open.result.transaction("handles", "readwrite").objectStore("handles").put(handle, "dist") : open.result.transaction("handles").objectStore("handles").get("dist")
                request.onsuccess = () => done(mode === "get" ? request.result as FileSystemDirectoryHandle | undefined : undefined)
                request.onerror = () => done(undefined)
            }
        } catch { done(undefined) }
    })
}

function connected(): void {
    ;(window as dist_window).jazu_dist = true
    document.querySelector(".dist_connect")?.remove()
    document.dispatchEvent(new Event("jazu:dist"))
}

async function accept(): Promise<boolean> {
    if (!await is_this_dist()) { directory = null; files.clear(); return false }
    connected()
    return true
}

function pick_with_input(): Promise<boolean> {
    return new Promise(done => {
        const input = document.createElement("input")
        input.type = "file"
        input.setAttribute("webkitdirectory", "")
        input.onchange = async () => {
            files.clear()
            // webkitRelativePath is "<folder>/<path inside>"; the folder name itself is not part of the dist.
            for (const file of Array.from(input.files ?? [])) files.set(file.webkitRelativePath.split("/").slice(1).join("/"), file)
            done(files.size > 0 ? await accept() : false)
        }
        input.addEventListener("cancel", () => done(true))
        input.click()
    })
}

/** Resolves false when a folder was chosen but is not this dist, true when connected or when the picker was dismissed. */
async function choose(): Promise<boolean> {
    const picker = (window as dist_window).showDirectoryPicker
    if (!picker) return pick_with_input()
    const remembered = await store("get") as permission_handle | undefined
    try {
        if (remembered && await remembered.requestPermission?.({ mode: "read" }) === "granted") {
            directory = remembered
            if (await accept()) return true
        }
    } catch { /* fall through to the picker */ }
    try {
        directory = await picker.call(window, { id: "jazu-dist", mode: "read" })
    } catch (error) {
        return (error as DOMException).name === "AbortError"
    }
    if (!await accept()) return false
    void store("set", directory!)
    return true
}

function show_button(): void {
    const footer = document.querySelector<HTMLElement>("footer.site_foot")
    if (!footer || footer.querySelector(".dist_connect")) return
    const wrapper = document.createElement("span"), button = document.createElement("button"), message = document.createElement("span")
    wrapper.className = "dist_connect"
    wrapper.style.cssText = "float:right;display:inline-flex;align-items:center;gap:.6em;flex-wrap:wrap;justify-content:flex-end"
    button.type = "button"
    button.textContent = text.connect
    button.style.cssText = "font:inherit;color:inherit;background:none;border:1px solid currentColor;border-radius:.4em;padding:.15em .7em;cursor:pointer"
    message.setAttribute("role", "alert")
    button.onclick = async () => {
        message.textContent = ""
        button.disabled = true
        try { if (!await choose()) message.textContent = text.wrong } finally { button.disabled = false }
    }
    wrapper.append(message, button)
    footer.append(wrapper)
}

if (is_file_site()) install_fetch()

export function init_dist(): void {
    if (!is_file_site()) return
    console.info("[jazu] Opened from file://: API calls are skipped, and files load from the dist folder once it is connected.")
    show_button()
    // Chromium can keep the permission between visits; reconnect quietly when it does.
    void (async () => {
        const remembered = await store("get") as permission_handle | undefined
        try {
            if (remembered && await remembered.queryPermission?.({ mode: "read" }) === "granted") { directory = remembered; await accept() }
        } catch { directory = null }
    })()
}
