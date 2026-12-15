import { test } from "node:test"
import assert from "node:assert/strict"
import { runInNewContext } from "node:vm"
import { buildSync } from "esbuild"

test("fresh SPA reads bypass offline snapshots while immutable assets and offline fallback stay cached", async () => {
    const handlers = new Map<string, (event: any) => void>()
    let offline = false, network_reads = 0, cache_reads = 0
    const source = buildSync({ entryPoints: ["desk/site/service_worker.ts"], bundle: true, write: false, format: "iife", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, {
        __PWA__: { version: "test", entries: [{ url: "/privacy/index.json" }, { url: "/assets/style.css" }], notifications: false, online_prefixes: [] },
        location: new URL("https://example.com/service-worker.js"),
        addEventListener: (name: string, handler: (event: any) => void) => handlers.set(name, handler),
        fetch: async () => { network_reads++; if (offline) throw new Error("Offline"); return new Response("fresh") },
        caches: { open: async () => ({ match: async () => { cache_reads++; return new Response("snapshot") } }) },
        URL, Request, Response,
    })
    const read = async (path: string, cache: RequestCache = "default") => {
        let response: Promise<Response> | undefined
        handlers.get("fetch")!({ request: new Request(`https://example.com${path}`, { cache }), respondWith: (value: Promise<Response>) => { response = value } })
        return (await response)?.text()
    }
    assert.equal(await read("/privacy/index.json", "no-store"), "fresh")
    assert.equal(network_reads, 1); assert.equal(cache_reads, 0)
    assert.equal(await read("/assets/style.css"), "snapshot")
    assert.equal(network_reads, 1)
    offline = true
    assert.equal(await read("/privacy/index.json", "no-store"), "snapshot")
    assert.equal(network_reads, 2); assert.equal(cache_reads, 2)
    assert.equal(await read("/api/_/session", "no-store"), undefined)
})

test("an isolation-only worker adds COOP and COEP to documents and workers and leaves everything else alone", async () => {
    const handlers = new Map<string, (event: any) => void>()
    const source = buildSync({ entryPoints: ["desk/site/service_worker.ts"], bundle: true, write: false, format: "iife", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, {
        __PWA__: { version: "", entries: [], notifications: false, online_prefixes: [], isolation_only: true },
        location: new URL("https://example.com/demo/jazu/service-worker.js?isolate=1"),
        addEventListener: (name: string, handler: (event: any) => void) => handlers.set(name, handler),
        fetch: async () => new Response("page", { headers: { "content-type": "text/html" } }),
        URL, Request, Response, Headers,
    })
    const read = async (mode: string, destination: string, path = "/demo/jazu/projects/") => {
        let response: Promise<Response> | undefined
        handlers.get("fetch")!({ request: { method: "GET", url: `https://example.com${path}`, mode, destination, headers: new Headers(), cache: "default" }, respondWith: (value: Promise<Response>) => { response = value } })
        return response && await response
    }
    const page = await read("navigate", "document")
    assert.equal(page?.headers.get("cross-origin-opener-policy"), "same-origin")
    assert.equal(page?.headers.get("cross-origin-embedder-policy"), "credentialless")
    assert.equal(page?.headers.get("content-type"), "text/html")
    assert.equal(await page?.text(), "page")
    assert.equal((await read("same-origin", "worker", "/demo/jazu/assets/runtime/w.js"))?.headers.get("cross-origin-embedder-policy"), "credentialless")
    assert.equal(await read("cors", "", "/demo/jazu/assets/a.css"), undefined)
})
