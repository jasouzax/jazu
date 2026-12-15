/*
 * WASM programs share memory with their workers, which browsers only allow on a cross-origin isolated page, and a
 * page is isolated by COOP and COEP response headers. A static host that cannot send them (Apache, nginx, python,
 * GitHub Pages, ...) would leave the terminal unusable, so the service worker adds the headers itself: the page
 * registers it, waits until it controls the page, and reloads once so the document comes back through it.
 * Needs https or localhost (service workers require a secure context); file:// cannot do this.
 */
import { site_root, is_file_site } from "./root.ts"
import { pwa_registration } from "./pwa.ts"

export type isolation_outcome = "isolated" | "reloading" | "unavailable"
const reload_guard = "jazu:isolation-reload"
let attempt: Promise<isolation_outcome> | undefined

function worker_isolates(worker: ServiceWorker | null): Promise<boolean> {
    return new Promise(done => {
        if (!worker) { done(false); return }
        const channel = new MessageChannel(), timer = setTimeout(() => done(false), 1500)
        channel.port1.onmessage = event => { clearTimeout(timer); done(!!event.data?.isolates) }
        worker.postMessage({ type: "jazu:ping" }, [channel.port2])
    })
}

function controlled(timeout: number): Promise<boolean> {
    return new Promise(done => {
        if (navigator.serviceWorker.controller) { done(true); return }
        const timer = setTimeout(() => done(!!navigator.serviceWorker.controller), timeout)
        navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(timer); done(true) }, { once: true })
    })
}

async function enable(): Promise<isolation_outcome> {
    if (window.crossOriginIsolated) return "isolated"
    if (!("serviceWorker" in navigator) || !isSecureContext || is_file_site()) return "unavailable"
    // Reloaded moments ago and still not isolated: this browser or host cannot do it, so do not loop.
    try { if (Date.now() - Number(sessionStorage.getItem(reload_guard) ?? 0) < 20000) return "unavailable" } catch { /* storage may be blocked */ }
    const root = new URL(site_root())
    const registration = await pwa_registration() ?? await navigator.serviceWorker.register(new URL(root.pathname === "/" ? "service-worker.js" : "service-worker.js?isolate=1", root).href, { scope: root.href, updateViaCache: "none" })
    await navigator.serviceWorker.ready
    // A worker from an older deployment may be active; let the waiting one take over so it can add the headers.
    if (!await worker_isolates(registration.active) && registration.waiting) {
        registration.waiting.postMessage({ type: "jazu:activate" })
        await new Promise(done => setTimeout(done, 500))
    }
    if (!await controlled(5000)) return "unavailable"
    try { sessionStorage.setItem(reload_guard, String(Date.now())) } catch { /* storage may be blocked */ }
    location.reload()
    return "reloading"
}

/** Resolves "reloading" once it has asked the browser to reload the page through the header-adding worker. */
export function enable_isolation(): Promise<isolation_outcome> {
    attempt ??= enable().catch((): isolation_outcome => "unavailable").finally(() => { attempt = undefined })
    return attempt
}
