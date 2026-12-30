/** HTML displays retain one sandboxed browsing context while views mount and unmount its viewport. */
import { site_url } from "../../site/root.ts"
import type { Program_Display } from "./view.ts"

export async function html_program(files: { name: string, file: Blob }[], entry: string, signal: AbortSignal, log: (message: string, error: boolean) => void, ready: (failed?: boolean) => void): Promise<{ displays(): Program_Display[], stop(): void, evaluate(code: string): void }> {
    const response = await fetch(site_url("/assets/program-frame.json"), { signal })
    if (!response.ok) throw new Error("HTML execution frame is unavailable")
    const manifest = await response.json()
    if (typeof manifest.script !== "string" || !manifest.script.startsWith("/assets/runtime/")) throw new Error("Invalid HTML execution frame")
    const content = new Map(files.map(file => [file.name, file.file])), scripts: string[] = [], styles: { path: string, text: string }[] = []
    const source = content.get(entry)
    if (!source) throw new Error("HTML entrypoint is missing")
    const parsed = new DOMParser().parseFromString(await source.text(), "text/html")
    const resolve = (path: string): string => new URL(path, `https://project.invalid/${entry}`).pathname.slice(1)
    for (const script of Array.from(parsed.querySelectorAll("script"))) {
        if (script.type && !/^(?:module|(?:text|application)\/(?:java|ecma)script)$/i.test(script.type)) continue
        if (script.type === "module") throw new Error("ES module HTML projects are not supported by this runtime")
        if (script.src) {
            if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(script.getAttribute("src")!)) throw new Error("External HTML scripts are not supported by this runtime")
            const file = content.get(resolve(script.getAttribute("src")!))
            if (!file) throw new Error(`Script not in Codebase: ${script.getAttribute("src")}`)
            scripts.push(await file.text())
        } else scripts.push(script.textContent || "")
        script.remove()
    }
    for (const element of parsed.querySelectorAll<HTMLMetaElement>('meta[http-equiv]')) if (/refresh|content-security-policy/i.test(element.httpEquiv)) element.remove()
    for (const style of parsed.querySelectorAll("style")) { styles.push({ path: entry, text: style.textContent || "" }); style.remove() }
    for (const link of parsed.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(link.getAttribute("href") || "")) throw new Error("External HTML stylesheets are not supported by this runtime")
        const name = resolve(link.getAttribute("href") || ""), file = content.get(name)
        if (!file) throw new Error(`Stylesheet not in Codebase: ${link.getAttribute("href")}`)
        styles.push({ path: name, text: await file.text() }); link.remove()
    }
    signal.throwIfAborted()
    const host = document.createElement("div"), frame = document.createElement("iframe"), token = crypto.randomUUID()
    host.className = "desk_program_frame_host"; frame.title = entry; frame.setAttribute("sandbox", "allow-scripts"); frame.referrerPolicy = "no-referrer"
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><script crossorigin="anonymous" src="${site_url(manifest.script)}"></script></head><body></body></html>`
    host.append(frame)
    const hide = () => { host.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:600px;pointer-events:none;opacity:0" }
    hide()
    let active: symbol | undefined, stopped = false, initialized = false
    const placements = new Map<symbol, () => void>()
    const startup = setTimeout(() => { log("HTML execution frame did not initialize; check blocked runtime resources", true); stop(); ready(true) }, 8000)
    const receive = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || stopped) return
        const data = event.data
        if (data?.type === "program:frame-ready") {
            if (!initialized) { initialized = true; frame.contentWindow!.postMessage({ type: "program:init", token, html: parsed.documentElement.outerHTML, scripts, styles, files, entry }, "*") }
            return
        }
        if (data?.token !== token) return
        if (data.type === "program:running") { clearTimeout(startup); ready() }
        else if (data.type === "program:failed") { clearTimeout(startup); ready(true) }
        else if (/^program:(log|info|debug|warn|error)$/.test(data.type)) log(String(data.value ?? ""), data.type === "program:error")
    }
    window.addEventListener("message", receive)
    const stop = () => { if (stopped) return; stopped = true; clearTimeout(startup); window.removeEventListener("message", receive); host.remove() }
    signal.addEventListener("abort", stop, { once: true }); document.body.append(host)
    return {
        stop,
        evaluate: code => { if (!stopped) frame.contentWindow?.postMessage({ type: "program:eval", token, code }, "*") },
        displays: () => stopped ? [] : [{ id: "html", label: entry, version: token, mount: view_signal => {
            const slot = document.createElement("div"), lease = active = Symbol(); slot.className = "desk_program_frame_slot"
            const place = () => { if (active !== lease || view_signal.aborted || !slot.isConnected) return; const rect = slot.getBoundingClientRect(); host.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;z-index:20` }
            placements.set(lease, place)
            const observer = new ResizeObserver(place); observer.observe(slot); window.addEventListener("scroll", place, true); window.addEventListener("resize", place)
            requestAnimationFrame(place)
            view_signal.addEventListener("abort", () => {
                observer.disconnect(); window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); placements.delete(lease)
                if (active === lease) { active = [...placements.keys()].at(-1); if (active) placements.get(active)!(); else hide() }
            }, { once: true })
            return slot
        } }],
    }
}
