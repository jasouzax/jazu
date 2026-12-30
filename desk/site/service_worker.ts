/* Public build snapshots are atomic. API, cookies, messages and private keys never enter CacheStorage. */
import { device_key, first_notification } from "../../shared/notification/store.ts"
import { preview_message, type Message_Notice } from "../../shared/notification/preview.ts"
import { online_route } from "../../shared/offline.ts"
declare const __PWA__: { version: string, entries: { url: string, revision: string }[], notifications: boolean, online_prefixes: string[], isolation_only?: boolean }
type Lifetime = { waitUntil(task: Promise<unknown>): void }
type Fetch_Event = Lifetime & { request: Request, respondWith(response: Promise<Response>): void }
const worker = globalThis as unknown as {
    location: Location, skipWaiting(): Promise<void>, clients: { claim(): Promise<void>, matchAll(options?: object): Promise<any[]>, openWindow(url: string): Promise<unknown> },
    registration: ServiceWorkerRegistration, addEventListener(type: string, listener: (event: any) => void): void
}
const cache_name = `jazu-public-${__PWA__.version}`
const allowed = new Set(__PWA__.entries.map(entry => entry.url))
// Registered as "service-worker.js?isolate=1" (or built without a PWA) the worker does nothing but add the headers that make
// a page cross-origin isolated, which WASM terminals need, so any static host works without configuring COOP and COEP.
// It is scoped to the one page that needs it and never waits for the offline precache of the PWA worker.
const isolation_only = !!__PWA__.isolation_only || new URL(worker.location.href).searchParams.has("isolate")
const isolating = (request: Request): boolean => request.mode === "navigate" || ["document", "iframe", "frame", "worker", "sharedworker"].includes(request.destination)
async function isolate(response: Response): Promise<Response> {
    if (response.type === "opaque" || response.type === "opaqueredirect" || !response.status || response.headers.has("cross-origin-embedder-policy")) return response
    const headers = new Headers(response.headers)
    headers.set("Cross-Origin-Opener-Policy", "same-origin")
    // credentialless keeps third-party images and fonts working, which require-corp would block.
    headers.set("Cross-Origin-Embedder-Policy", "credentialless")
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
// UI reports are best-effort: a closed client must not invalidate a verified snapshot.
async function offline_status(phase: "installing" | "waiting" | "failed", completed: number): Promise<void> {
    try {
        for (const client of await worker.clients.matchAll({ type: "window", includeUncontrolled: true })) client.postMessage({ type: "jazu:offline-status", phase, completed, total: __PWA__.entries.length, version: __PWA__.version })
    } catch (error) { console.warn("Offline status delivery failed", error) }
}
worker.addEventListener("install", (event: Lifetime) => event.waitUntil((async () => {
    if (isolation_only) { await worker.skipWaiting(); return }
    const controller = new AbortController()
    let jobs: Promise<void>[] = [], completed = 0
    await offline_status("installing", completed)
    try {
        const cache = await caches.open(cache_name)
        // Bounded parallelism avoids exhausting mobile connections or memory with hundreds of fonts.
        let index = 0
        jobs = Array.from({ length: 4 }, async () => {
            while (index < __PWA__.entries.length) {
                controller.signal.throwIfAborted()
                const entry = __PWA__.entries[index++]
                // Pages serves "/x/index.html" from "/x/" (308), so request the canonical URL and cache it under the allowlisted name.
                const source = entry.url.endsWith("/index.html") ? entry.url.slice(0, -"index.html".length) : entry.url
                const response = await fetch(source, { credentials: "omit", cache: "reload", redirect: "follow", signal: controller.signal })
                // Same-origin redirects are tolerated because the revision hash below proves the bytes; anything else is rejected.
                if (!response.ok || response.type === "opaque" || response.headers.has("set-cookie") || new URL(response.url).origin !== worker.location.origin) throw new Error(`Offline download failed: ${entry.url}`)
                // Never combine a cached old page with assets from a newer deployment.
                const bytes = await response.arrayBuffer()
                controller.signal.throwIfAborted()
                const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte => byte.toString(16).padStart(2, "0")).join("")
                if (hash !== entry.revision) throw new Error(`Offline revision changed: ${entry.url}`)
                controller.signal.throwIfAborted()
                await cache.put(entry.url, new Response(bytes, { status: response.status, headers: response.headers }))
                controller.signal.throwIfAborted(); completed++
                if (completed % Math.max(1, Math.ceil(__PWA__.entries.length / 20)) === 0) await offline_status("installing", completed)
            }
        })
        await Promise.all(jobs)
        await offline_status("waiting", completed)
    } catch (error) {
        controller.abort(error)
        // A failed parallel download must settle before deletion, so late writes cannot recreate partial state.
        await Promise.allSettled(jobs)
        await caches.delete(cache_name); await offline_status("failed", completed)
        throw error
    }
    // Updates wait until old documents close, preserving each build's coherent asset graph.
})()))
worker.addEventListener("activate", (event: Lifetime) => event.waitUntil((async () => {
    if (!isolation_only) for (const name of await caches.keys()) if (name.startsWith("jazu-public-") && name !== cache_name) await caches.delete(name)
    await worker.clients.claim()
    if (!isolation_only) for (const client of await worker.clients.matchAll()) client.postMessage({ type: "jazu:offline-ready", version: __PWA__.version })
})()))
worker.addEventListener("fetch", (event: Fetch_Event) => {
    const url = new URL(event.request.url)
    if (event.request.method !== "GET" || url.origin !== worker.location.origin || url.pathname.startsWith("/api/") || event.request.headers.has("range")) return
    if (isolation_only) {
        if (isolating(event.request) && !(event.request.cache === "only-if-cached" && event.request.mode !== "same-origin")) event.respondWith(fetch(event.request).then(isolate))
        return
    }
    if (online_route(url.pathname, __PWA__.online_prefixes)) {
        if (event.request.mode === "navigate") event.respondWith((async () => {
            try { return await fetch(event.request) }
            catch { return (await (await caches.open(cache_name)).match("/offline.html")) ?? new Response("Connection required", { status: 503, headers: { "content-type": "text/plain", "cache-control": "no-store" } }) }
        })())
        return
    }
    let path = url.pathname
    if (!allowed.has(path)) path = path.endsWith("/") ? `${path}index.html` : `${path}/index.html`
    if (!allowed.has(path)) return
    event.respondWith((async () => {
        // SPA content reads explicitly bypass old snapshots after owner edits.
        // Cached documents remain available when the network is unavailable.
        if (event.request.mode === "navigate" || event.request.cache === "no-store") try { return await fetch(event.request) } catch {}
        return (await (await caches.open(cache_name)).match(path)) ?? fetch(event.request)
    })())
})
async function show_message(data: Message_Notice): Promise<void> {
    if (!__PWA__.notifications || !data || data.channel !== "work") return
    const key = await device_key()
    if (!key) return
    let text: string
    try { text = await preview_message(data, key) }
    catch {
        // Recheck auth before showing even a generic preview or using a stale device key.
        try {
            const response = await fetch("/api/_/session", { credentials: "same-origin", cache: "no-store" })
            if (!response.ok) return
            const auth = await response.json()
            if (auth.user?.email !== key.email) { await device_key(null); return }
        } catch { return }
        text = "Open the app to read this message."
    }
    const clients = await worker.clients.matchAll({ type: "window", includeUncontrolled: true })
    // A visible document owns in-page delivery; hidden/closed applications receive the native alert.
    if (clients.some(client => client.visibilityState === "visible")) {
        for (const client of clients) if (client.visibilityState === "visible") client.postMessage({ type: "jazu:push", notice: data })
        return
    }
    if (!await first_notification(`${key.email}:${data.channel}:${data.conversation}:${data.id}`)) return
    const target = new URL(data.href, worker.location.origin)
    const href = target.origin === worker.location.origin && target.pathname.startsWith("/work/") ? target.pathname + target.search : "/work/"
    await worker.registration.showNotification(String(data.sender).slice(0, 254), { body: text, tag: `${data.channel}:${data.conversation}:${data.id}`, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { href } })
}
worker.addEventListener("push", (event: Lifetime & { data?: { json(): any } }) => {
    try { const data = event.data?.json(); event.waitUntil(show_message(data)) } catch {}
})
worker.addEventListener("message", (event: Lifetime & { data: any, source?: { url?: string } }) => {
    if (!event.source?.url || new URL(event.source.url).origin !== worker.location.origin) return
    if (event.data?.type === "jazu:notify") event.waitUntil(show_message(event.data.notice))
    if (event.data?.type === "jazu:clear-notifications") event.waitUntil((async () => {
        for (const notification of await worker.registration.getNotifications()) notification.close()
    })())
})
worker.addEventListener("notificationclick", (event: Lifetime & { notification: Notification }) => {
    event.notification.close()
    event.waitUntil((async () => {
        const target = new URL(event.notification.data?.href ?? "/work/", worker.location.origin)
        if (target.origin !== worker.location.origin) return
        const clients = await worker.clients.matchAll({ type: "window", includeUncontrolled: true })
        for (const client of clients) if (new URL(client.url).origin === target.origin) { await client.navigate(target.href); await client.focus(); return }
        await worker.clients.openWindow(target.href)
    })())
})
