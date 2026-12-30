/** Public offline snapshot lifecycle. Registration failures are retryable; downloads never block foreground readiness. */
import { site_root, is_file_site } from "./root.ts"
type Phase = "disabled" | "checking" | "installing" | "waiting" | "ready" | "failed"
let registration: Promise<ServiceWorkerRegistration | null> | undefined
let current: ServiceWorkerRegistration | null = null, phase: Phase = "disabled", completed = 0, total = 0
const watched = new WeakSet<ServiceWorker>(), bound = new WeakSet<ServiceWorkerRegistration>(), latest = new WeakMap<ServiceWorkerRegistration, ServiceWorker>()

function labels(): Record<string, string> {
    const value = document.querySelector<HTMLElement>("[data-offline-cache]")?.dataset.cacheLabels
    return value ? JSON.parse(value) : {}
}
function paint_cache(): void {
    const button = document.querySelector<HTMLButtonElement>("[data-offline-cache]"), words = labels()
    if (button) {
        const row = button.closest<HTMLElement>("li")
        if (row) row.hidden = phase === "disabled"
        button.dataset.offlinePhase = phase
        button.disabled = ["checking", "installing", "waiting"].includes(phase)
        const label = button.querySelector('[role="status"]')
        if (label) label.textContent = (words[phase] || "").replace("{completed}", String(completed)).replace("{total}", String(total))
        button.title = words[phase === "failed" ? "retry" : "check"] || ""
    }
    if (phase === "failed") document.dispatchEvent(new CustomEvent("jazu:notice", { detail: {
        key: "site:offline-cache", title: words.failed, body: words.retry, open: () => { void pwa_registration(true) },
    } }))
    else document.dispatchEvent(new CustomEvent("jazu:notice-gone", { detail: { key: "site:offline-cache" } }))
}
function status(next: Phase, count = 0, size = 0): void { phase = next; completed = count; total = size; paint_cache() }
function observe(reg: ServiceWorkerRegistration, worker: ServiceWorker | null): void {
    if (!worker || watched.has(worker)) return
    watched.add(worker); latest.set(reg, worker)
    const changed = (): void => {
        if (current !== reg || latest.get(reg) !== worker) return
        if (worker.state === "redundant") {
            if (!reg.installing || reg.installing === worker) status("failed")
        } else if (worker.state === "installed") status(reg.active ? "waiting" : "installing", completed, total)
        else if (worker.state === "activated") status("ready")
    }
    worker.addEventListener("statechange", changed)
}
export function pwa_registration(retry = false): Promise<ServiceWorkerRegistration | null> {
    if (retry) registration = undefined
    return registration ??= (async () => {
        // Root snapshots exclude private APIs and toolchains. Isolation-only workers have separate scopes/ownership.
        if (!("serviceWorker" in navigator) || !isSecureContext || is_file_site() || new URL(site_root()).pathname !== "/") { status("disabled"); return null }
        status("checking")
        const response = await fetch("/manifest.webmanifest", { cache: "no-cache" })
        if (!response.ok) throw new Error(`Offline manifest failed (${response.status})`)
        if (!(await response.json()).jazu?.pwa?.enabled) { status("disabled"); return null }
        const reg = await navigator.serviceWorker.register("/service-worker.js", { scope: "/", updateViaCache: "none" })
        current = reg
        if (!bound.has(reg)) {
            bound.add(reg)
            reg.addEventListener("updatefound", () => { if (current === reg) { status("installing"); observe(reg, reg.installing) } })
        }
        observe(reg, reg.installing ?? reg.waiting)
        if (retry && !reg.installing) await reg.update()
        if (reg.installing) { status("installing"); observe(reg, reg.installing) }
        else if (reg.waiting) status("waiting")
        else if (reg.active && !new URL(reg.active.scriptURL).searchParams.has("isolate")) status("ready")
        else status("failed")
        return reg
    })().catch(error => {
        console.warn("Offline snapshot registration failed", error)
        registration = undefined; status("failed"); return null
    })
}
export function init_pwa(): void {
    window.addEventListener("load", () => { void pwa_registration() }, { once: true })
    if (document.readyState === "complete") void pwa_registration()
    navigator.serviceWorker?.addEventListener("message", event => {
        if (!current || ![current.installing, current.waiting, current.active].includes(event.source as ServiceWorker)) return
        if (current.installing && event.source !== current.installing) return
        if (event.data?.type === "jazu:offline-ready") { status("ready"); return }
        if (event.data?.type !== "jazu:offline-status") return
        const { phase: next, completed: count, total: size } = event.data
        if (!["installing", "waiting", "failed"].includes(next) || !Number.isSafeInteger(count) || !Number.isSafeInteger(size) || count < 0 || count > size) return
        status(next, count, size)
    })
    document.addEventListener("click", event => {
        if ((event.target as Element).closest?.("[data-offline-cache]") && !["checking", "installing", "waiting"].includes(phase)) void pwa_registration(true)
    })
    const paint = () => {
        document.documentElement.toggleAttribute("data-offline", !navigator.onLine)
        const labels = document.querySelector<HTMLElement>("[data-notifications]")?.dataset
        let banner = document.getElementById("pwa_offline")
        if (navigator.onLine) { banner?.remove(); return }
        if (!banner) { banner = document.createElement("p"); banner.id = "pwa_offline"; banner.className = "pwa_offline"; banner.setAttribute("role", "status"); document.body.append(banner) }
        banner.textContent = labels?.offlineLabel ?? "Offline · Available local tools can keep working. Remote services and uncached resources need a connection."
    }
    window.addEventListener("online", paint); window.addEventListener("offline", paint)
    document.addEventListener("jazu:page", () => { paint(); paint_cache() }); paint(); paint_cache()
}
