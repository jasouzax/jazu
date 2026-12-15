/*
 * WASM programs share memory with their workers, which browsers only allow on a cross-origin isolated page, and a
 * page is isolated by COOP and COEP response headers. A static host that cannot send them (Apache, nginx, python,
 * GitHub Pages, ...) would leave the terminal unusable, so a small service worker adds the headers itself: the page
 * registers it for its own directory (and for assets/, where the workers' scripts live), waits for it to activate (milliseconds, unlike the PWA worker whose install
 * downloads the whole site), and reloads once so the document comes back through it.
 * Needs https or localhost (service workers require a secure context); file:// cannot do this.
 */
import { site_root, is_file_site } from "./root.ts"

export type isolation_outcome = "isolated" | "reloading" | "unavailable"
const reload_guard = "jazu:isolation-reload"
let attempt: Promise<isolation_outcome> | undefined

function activated(worker: ServiceWorker | null): Promise<boolean> {
    return new Promise(done => {
        if (!worker) { done(false); return }
        if (worker.state === "activated") { done(true); return }
        const timer = setTimeout(() => done(worker.state === "activated"), 10000)
        worker.addEventListener("statechange", () => { if (worker.state === "activated") { clearTimeout(timer); done(true) } else if (worker.state === "redundant") { clearTimeout(timer); done(false) } })
    })
}

function our_worker_controls(): boolean {
    return !!navigator.serviceWorker?.controller?.scriptURL.includes("isolate=1")
}

async function enable(): Promise<isolation_outcome> {
    const root = new URL(site_root()), script = new URL("service-worker.js?isolate=1", root).href
    if (window.crossOriginIsolated) {
        // Isolated by the headers of the host: nothing to do. Isolated by our worker: its registration for assets/ must
        // exist too, or the programs' worker scripts come back without the headers and the browser blocks them.
        if (!our_worker_controls()) return "isolated"
        const covering = await navigator.serviceWorker.register(script, { scope: new URL("assets/", root).href, updateViaCache: "none" })
        return await activated(covering.installing ?? covering.waiting ?? covering.active) ? "isolated" : "unavailable"
    }
    if (!("serviceWorker" in navigator) || !isSecureContext || is_file_site()) return "unavailable"
    // Reloaded moments ago and still not isolated: this browser or host cannot do it, so do not loop.
    try { if (Date.now() - Number(sessionStorage.getItem(reload_guard) ?? 0) < 20000) return "unavailable" } catch { /* storage may be blocked */ }
    const directory = new URL("./", location.href)
    // The offline (PWA) worker owns the scope of the site root, and registering there would replace it; the root page
    // therefore gets a scope that matches only its explicit index.html URL.
    const at_root = directory.href === root.href
    const scope = at_root ? new URL("index.html", root).href : directory.href
    // A browser picks the worker that handles a request for a worker script by the script's own URL, not by the page
    // that creates it, so the programs' workers (assets/runtime/wasm_worker.*.js and friends) need the headers from a
    // registration that covers assets/ as well.
    const registrations = await Promise.all([scope, new URL("assets/", root).href].map(path => navigator.serviceWorker.register(script, { scope: path, updateViaCache: "none" })))
    const ready = await Promise.all(registrations.map(registration => activated(registration.installing ?? registration.waiting ?? registration.active)))
    if (ready.includes(false)) return "unavailable"
    try { sessionStorage.setItem(reload_guard, String(Date.now())) } catch { /* storage may be blocked */ }
    if (at_root) location.replace(new URL(`index.html${location.search}${location.hash}`, root).href)
    else location.reload()
    return "reloading"
}

/** Resolves "reloading" once it has asked the browser to reload the page through the header-adding worker. */
export function enable_isolation(): Promise<isolation_outcome> {
    attempt ??= enable().catch((): isolation_outcome => "unavailable").finally(() => { attempt = undefined })
    return attempt
}
