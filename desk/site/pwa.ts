import { site_root, is_file_site } from "./root.ts"
let registration: Promise<ServiceWorkerRegistration | null> | undefined
export function pwa_registration(): Promise<ServiceWorkerRegistration | null> {
    return registration ??= (async () => {
        // The worker and its precache are written for a site served from the origin root.
        if (!("serviceWorker" in navigator) || !isSecureContext || is_file_site() || new URL(site_root()).pathname !== "/") return null
        const response = await fetch("/manifest.webmanifest", { cache: "no-cache" })
        if (!response.ok || !(await response.json()).jazu?.pwa?.enabled) return null
        return navigator.serviceWorker.register("/service-worker.js", { scope: "/", updateViaCache: "none" })
    })().catch(() => null)
}
export function init_pwa(): void {
    window.addEventListener("load", () => { void pwa_registration() }, { once: true })
    if (document.readyState === "complete") void pwa_registration()
    const paint = () => {
        document.documentElement.toggleAttribute("data-offline", !navigator.onLine)
        const labels = document.querySelector<HTMLElement>("[data-notifications]")?.dataset
        let banner = document.getElementById("pwa_offline")
        if (navigator.onLine) { banner?.remove(); return }
        if (!banner) { banner = document.createElement("p"); banner.id = "pwa_offline"; banner.className = "pwa_offline"; banner.setAttribute("role", "status"); document.body.append(banner) }
        banner.textContent = labels?.offlineLabel ?? "Offline · Available local tools can keep working. Remote services and uncached resources need a connection."
    }
    window.addEventListener("online", paint); window.addEventListener("offline", paint); document.addEventListener("jazu:page", paint); paint()
}
