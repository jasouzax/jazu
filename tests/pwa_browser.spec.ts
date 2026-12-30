import { test, expect } from "@playwright/test"
import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { createHash } from "node:crypto"
import { buildSync } from "esbuild"
import { serve } from "../src/action/serve/http.ts"

test("offline download failures are visible and retry without blocking public pages or retaining partial caches", async ({ page, context }) => {
    const out = resolve("dist"), entries = await Promise.all(["offline.html", "privacy/index.html"].map(async path => ({ url: `/${path}`, revision: createHash("sha256").update(await readFile(resolve(out, path))).digest("hex") })))
    const script = buildSync({ entryPoints: ["desk/site/service_worker.ts"], bundle: true, write: false, format: "iife", platform: "browser", define: { __PWA__: JSON.stringify({ version: "recovery-test", entries, notifications: false, online_prefixes: ["/desk", "/server", "/work"] }) } }).outputFiles[0].text
    const server = serve(out, 0)
    let fault: "manifest" | "asset" | "none" = "manifest"
    const handlers = server.listeners("request")
    // Reuse the real static server for all foreground files and headers; fault only the two install stages.
    server.removeAllListeners("request")
    server.on("request", (request, response) => {
        const path = new URL(request.url || "/", "http://localhost").pathname
        if (fault === "manifest" && path === "/manifest.webmanifest" || fault === "asset" && path === "/privacy/") { response.writeHead(503); response.end("Unavailable"); return }
        if (path === "/service-worker.js") { response.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }); response.end(script); return }
        for (const handler of handlers) handler.call(server, request, response)
    })
    try {
        if (!server.listening) await once(server, "listening")
        const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
        await page.goto(origin)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "", { timeout: 30000 })
        const status = page.locator("[data-offline-cache]")
        await expect(status).toHaveAttribute("data-offline-phase", "failed")
        const retry = async () => {
            const tray = page.locator("#head_tray_notices")
            if (!(await tray.evaluate(node => (node as HTMLDetailsElement).open))) await tray.locator(":scope > summary").click()
            await tray.getByRole("button", { name: /Offline pages download failed/ }).click()
        }
        fault = "asset"; await retry()
        await expect(status).toHaveAttribute("data-offline-phase", "failed", { timeout: 30000 })
        expect(await page.evaluate(() => caches.keys())).not.toContain("jazu-public-recovery-test")
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
        fault = "none"; await retry()
        await expect(status).toHaveAttribute("data-offline-phase", "ready", { timeout: 30000 })
        await page.locator("#head_account > summary").click()
        await expect(status).toBeVisible()
        await expect(status.getByRole("status")).toHaveText("Offline public pages ready · Check updates")
        await expect(status.locator(".list_drop_icon")).not.toHaveText(/Offline|Saving/)
        const paths = await page.evaluate(async () => (await (await caches.open("jazu-public-recovery-test")).keys()).map(request => new URL(request.url).pathname))
        expect(paths.sort()).toEqual(["/offline.html", "/privacy/index.html"])
        await page.reload()
        await expect(status).toHaveAttribute("data-offline-phase", "ready", { timeout: 30000 })
        await context.setOffline(true)
        await page.goto(`${origin}/privacy/`)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "", { timeout: 30000 })
        await expect(page.locator("#pwa_offline")).toContainText("Available local tools can keep working")
    } finally {
        await context.setOffline(false)
        const closed = new Promise<void>((done, fail) => server.close(error => error ? fail(error) : done()))
        server.closeAllConnections(); await closed
    }
})
test("downloads public snapshots and both themes, then navigates unvisited pages offline without caching private APIs or toolchains", async ({ page, context }) => {
    await page.goto("/")
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), { timeout: 150000 })
    const snapshot = await page.evaluate(async () => {
        const names = await caches.keys(), cache = await caches.open(names.find(name => name.startsWith("jazu-public-"))!)
        const urls = (await cache.keys()).map(request => new URL(request.url).pathname)
        return { names, urls }
    })
    expect(snapshot.urls).toContain("/ja/index.html")
    expect(snapshot.urls).toContain("/privacy/index.html")
    expect(snapshot.urls.some(url => url.startsWith("/assets/themes/default/"))).toBe(true)
    expect(snapshot.urls.some(url => url.startsWith("/assets/themes/memory/"))).toBe(true)
    expect(snapshot.urls.some(url => url.startsWith("/api/") || url.startsWith("/assets/wasm/"))).toBe(false)
    expect(snapshot.urls.some(url => /^\/(?:ja\/)?(?:desk|server|work)(?:\/|$)/.test(url))).toBe(false)
    await context.setOffline(true)
    await page.goto("/privacy/")
    await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "", { timeout: 30000 })
    await expect(page.locator("#pwa_offline")).toContainText("Offline")
    await expect(page.locator("#pwa_offline")).toContainText("Available local tools can keep working")
    await page.goto("/ja/")
    await expect(page.locator("html")).toHaveAttribute("lang", "ja")
    await expect(page.locator("#pwa_offline")).toContainText("利用可能なローカルツール")
    await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "", { timeout: 30000 })
    await page.evaluate(() => { localStorage.setItem("jazu_theme", "memory") })
    await page.reload()
    await expect(page.locator("html")).toHaveAttribute("data-theme", "memory", { timeout: 30000 })
    expect(await page.evaluate(async () => { try { await fetch("/api/_/session"); return false } catch { return true } })).toBe(true)
    await page.screenshot({ path: ".cache/pwa-offline-memory.png", fullPage: true })
    for (const path of ["/desk/", "/server/", "/work/", "/ja/server/"]) {
        await page.goto(path)
        await expect(page.getByRole("heading", { name: "Connection required" })).toBeVisible()
        await expect(page.locator(".desk")).toHaveCount(0)
        expect(await page.evaluate(() => location.pathname)).toBe(path)
    }
    await page.getByRole("link", { name: "Browse the offline website" }).click()
    await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "", { timeout: 30000 })
    await expect(page.locator("#main-content")).toBeVisible()
})
