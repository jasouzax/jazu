/** Registration recovery and lifecycle races use the real browser module with controlled platform events. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { runInNewContext } from "node:vm"
import { buildSync } from "esbuild"
import { parseHTML } from "linkedom"

const source = buildSync({ entryPoints: ["desk/site/pwa.ts"], bundle: true, write: false, format: "iife", globalName: "fixture", platform: "browser" }).outputFiles[0].text
function events() {
    const handlers = new Map<string, ((event: any) => void)[]>()
    return { addEventListener(name: string, callback: (event: any) => void) { handlers.set(name, [...(handlers.get(name) || []), callback]) }, emit(name: string, event: any = {}) { for (const callback of handlers.get(name) || []) callback(event) } }
}
function fixture(fetch: () => Promise<unknown>, register: () => Promise<unknown>) {
    const { document, window } = parseHTML('<html><body><ul><li hidden><button data-offline-cache><span aria-hidden="true">download</span><span role="status"></span></button></li></ul></body></html>')
    document.documentElement.dataset.siteRoot = "https://example.com/"
    const button = document.querySelector<HTMLButtonElement>("button")!
    button.dataset.cacheLabels = JSON.stringify({ checking: "Checking", installing: "Saving {completed}/{total}", waiting: "Waiting", ready: "Ready", failed: "Failed", retry: "Retry", check: "Check" })
    const service_worker = { ...events(), register }, notices = new Map<string, any>(), warnings: unknown[] = []
    document.addEventListener("jazu:notice", (event: any) => notices.set(event.detail.key, event.detail))
    document.addEventListener("jazu:notice-gone", (event: any) => notices.delete(event.detail.key))
    const context: any = { window, document, navigator: { onLine: true, serviceWorker: service_worker }, location: new URL("https://example.com/"), isSecureContext: true, URL, fetch, CustomEvent: window.CustomEvent, console: { warn: (...args: unknown[]) => warnings.push(args) } }
    runInNewContext(source, context)
    context.fixture.init_pwa()
    return { ...context.fixture, button, notices, warnings, service_worker }
}
const manifest = async () => ({ ok: true, json: async () => ({ jazu: { pwa: { enabled: true } } }) })
test("failed registration publishes a retry action and does not poison later attempts", async () => {
    let unavailable = true, registrations = 0
    const active = { scriptURL: "https://example.com/service-worker.js" }, reg = { ...events(), active, installing: null, waiting: null, update: async () => {} }
    const host = fixture(async () => { if (unavailable) throw new Error("Network unavailable"); return manifest() }, async () => { registrations++; return reg })
    assert.equal(await host.pwa_registration(), null)
    assert.equal(host.button.dataset.offlinePhase, "failed"); assert.equal(host.notices.size, 1)
    assert.equal(registrations, 0); assert.equal(host.warnings.length, 1)
    unavailable = false
    host.notices.get("site:offline-cache").open()
    await host.pwa_registration()
    assert.equal(registrations, 1); assert.equal(host.button.dataset.offlinePhase, "ready"); assert.equal(host.notices.size, 0)
    assert.equal(host.button.closest("li")!.hidden, false)
})
test("progress and failed-install retry ignore unrelated and superseded workers", async () => {
    const first = { ...events(), state: "installing", scriptURL: "https://example.com/service-worker.js" }, second = { ...events(), state: "installing", scriptURL: first.scriptURL }
    const reg: any = { ...events(), active: null, installing: first, waiting: null }
    const host = fixture(manifest, async () => reg)
    await host.pwa_registration()
    host.service_worker.emit("message", { source: first, data: { type: "jazu:offline-status", phase: "installing", completed: 3, total: 10 } })
    assert.equal(host.button.querySelector('[role="status"]')?.textContent, "Saving 3/10")
    assert.equal(host.button.querySelector('[aria-hidden="true"]')?.textContent, "download")
    host.service_worker.emit("message", { source: {}, data: { type: "jazu:offline-ready" } })
    assert.equal(host.button.dataset.offlinePhase, "installing")
    reg.installing = null; first.state = "redundant"; first.emit("statechange")
    assert.equal(host.button.dataset.offlinePhase, "failed")
    reg.installing = second
    await host.pwa_registration(true)
    first.emit("statechange")
    assert.equal(host.button.dataset.offlinePhase, "installing")
    reg.active = first; reg.installing = null; reg.waiting = second; second.state = "installed"; second.emit("statechange")
    assert.equal(host.button.dataset.offlinePhase, "waiting"); assert.equal(host.button.disabled, true)
    reg.waiting = null; reg.active = second; second.state = "activated"; second.emit("statechange")
    assert.equal(host.button.dataset.offlinePhase, "ready"); assert.equal(host.notices.size, 0)
})
