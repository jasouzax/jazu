import { test, expect } from "./desk_fixture.ts"

test("portrait menu fills a short page and retains its header paint", async ({ page }) => {
    await page.setViewportSize({ width: 585, height: 867 }); await page.goto("/")
    await page.locator("#head_menu > summary").click()
    const head = page.locator(".desk_side_head")
    expect(await head.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)")
    const geometry = await page.locator(".desk_side").evaluate(side => {
        const page = [...side.children].find(el => el.classList.contains("desk_side_page") && getComputedStyle(el).display !== "none")!
        return { side: side.getBoundingClientRect().bottom, page: page.getBoundingClientRect().bottom }
    })
    expect(Math.abs(geometry.side - geometry.page)).toBeLessThan(3)
    await page.screenshot({ path: ".cache/general-portrait.png" })
})

test("static research HTML prints without running page scripts", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false })
    const page = await context.newPage()
    await page.goto("http://127.0.0.1:8127/projects/jazu")
    await page.emulateMedia({ media: "print" })
    await expect(page.locator("html")).toHaveAttribute("data-print-default", "overview")
    await expect(page.locator(".research_print")).toBeVisible()
    await expect(page.locator("#head")).toBeHidden()
    await expect(page.locator(".desk")).toBeHidden()
    await page.pdf({ path: ".cache/pdf-review/chrome-fixed.pdf", preferCSSPageSize: true })
    await context.close()
})

test("VSCodium uses full-height activity bar, visible controls and a right-aligned toolbar", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" })
    await page.addInitScript(() => { localStorage.setItem("jazu_theme", "vscodium"); localStorage.setItem("jazu_mode", "dark") })
    await page.goto("/desk")
    await expect(page.locator("#head_mini")).toBeVisible()
    const head = await page.locator("#head_path").boundingBox(), logo = await page.locator("#head_signature").boundingBox()
    expect(head!.x - logo!.x - logo!.width).toBeLessThan(70)
    const side = await page.locator(".desk_side").boundingBox(), desk = await page.locator(".desk").boundingBox()
    expect(side!.height).toBeGreaterThan(desk!.height - 20)
    await page.locator("#head_new").click()
    const input = page.locator(".desk_wbox:visible .desk_wbox_body_empty_input").first()
    await input.setInputFiles({ name: "example.html", mimeType: "text/html", buffer: Buffer.from("<!doctype html>\n<p>sample</p>\n".repeat(80)) })
    const window = page.locator(".desk_wbox").filter({ has: page.locator(".desk_wbox_body_text") }).first()
    await expect(window).toBeVisible()
    const actions = await window.locator(".desk_wbox_head_actions").boundingBox(), bounds = await window.boundingBox()
    expect(bounds!.x + bounds!.width - actions!.x - actions!.width).toBeLessThan(15)
    await expect(window.locator(".desk_wbox_body_text_tog")).toHaveCSS("background-color", await window.locator(".desk_wbox_body_text").evaluate(el => getComputedStyle(el).backgroundColor))
    await page.screenshot({ path: ".cache/general-vscodium.png" })
})

test("VSCodium paints the frame, layers breadcrumb menus over tabs and aligns window bottoms", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" })
    await page.addInitScript(() => localStorage.setItem("jazu_theme", "vscodium"))
    await page.setViewportSize({ width: 1916, height: 865 })
    await page.goto("/")
    await page.locator("#main-content").focus()
    await expect(page.locator("#main-content")).toHaveCSS("outline-style", "none")
    expect(await page.locator("html").evaluate(el => getComputedStyle(el).backgroundColor)).toBe(await page.locator("body").evaluate(el => getComputedStyle(el).backgroundColor))
    await page.locator("#head_div > summary").click()
    const dropdown = page.locator("#head_div > .list_drop")
    await expect(dropdown).toBeVisible()
    expect(await dropdown.evaluate(el => {
        const rect = el.getBoundingClientRect(), tabs = document.querySelector("#head_tabs")!.getBoundingClientRect()
        return el.contains(document.elementFromPoint(rect.left + 20, tabs.top + tabs.height / 2))
    })).toBe(true)
    await page.screenshot({ path: ".cache/vscodium-dropdown-frame.png" })
    await page.locator("#head_new").click()
    await expect(page.locator(".desk")).toHaveAttribute("data-display-mode", "window")
    const checkBottom = async () => {
        const geometry = await page.evaluate(() => {
            const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
            return { height: innerHeight, documentHeight: document.documentElement.scrollHeight, side: rect(".desk_side").bottom, icon: rect("#head_theme").bottom, footer: rect(".site_foot").top, window: rect(".desk_wbox:not([hidden])").bottom }
        })
        expect(geometry.documentHeight).toBeLessThanOrEqual(geometry.height + 1)
        expect(geometry.icon).toBeLessThanOrEqual(geometry.side + 1)
        expect(Math.abs(geometry.side - geometry.window)).toBeLessThan(2)
        expect(geometry.footer - geometry.side).toBeLessThan(10)
    }
    await checkBottom()
    await page.locator("#head_menu > summary").click()
    await checkBottom()
    await page.screenshot({ path: ".cache/vscodium-window-bottom.png" })
    await page.setViewportSize({ width: 1280, height: 720 })
    await checkBottom()
})

test("nested outline heads remain opaque and occupy separate sticky rows", async ({ page }) => {
    await page.goto("/projects/jazu")
    if (await page.locator("#head_menu").getAttribute("open") === null) await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
    const overview = page.locator(".desk_overview")
    await expect(overview).toBeVisible()
    const heading = overview.locator('.research_paper_section[data-depth="2"] > .research_paper_heading').first()
    await heading.scrollIntoViewIfNeeded()
    const style = await heading.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, top: getComputedStyle(el).top, parentTop: getComputedStyle(el.closest('.research_paper_section[data-depth="1"]')!.querySelector(':scope > .research_paper_heading')!).top }))
    expect(style.background).not.toContain("rgba")
    expect(parseFloat(style.top)).toBeGreaterThan(parseFloat(style.parentTop))
    await page.screenshot({ path: ".cache/general-outline.png" })
})

test("child computers survive reload and preserve their parent relationship", async ({ page }) => {
    await page.goto("/desk")
    await page.evaluate(async () => {
        const file = await (await navigator.storage.getDirectory()).getFileHandle("child-overlay.txt", { create: true })
        const writer = await file.createWritable(); await writer.write("parent bytes"); await writer.close()
    })
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    const bar = page.locator('[data-options-for="desk:computes"]')
    await expect(bar.getByRole("button", { name: "Child computer", exact: true })).toHaveCount(0)
    await bar.getByRole("button", { name: "Compute", exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as any).jazu_computes_snapshot?.selected)).not.toBe("vfs")
    const selected = await page.evaluate(() => (window as any).jazu_computes_snapshot.selected)
    await page.locator("#head_new").click()
    const address = page.locator(".desk_wbox:visible .desk_wbox_head_path").first()
    await address.fill("file:///home/user/child-overlay.txt"); await address.press("Enter")
    const editor = page.locator(".desk_wbox:visible .desk_wbox_body_text_input").first()
    await expect(editor).toHaveValue("parent bytes")
    await editor.fill("child bytes")
    await page.locator(".desk_wbox:visible .desk_wbox_head_save").first().click()
    await expect.poll(() => page.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle("child-overlay.txt")).getFile()).text())).toBe("parent bytes")
    await page.reload()
    await expect.poll(() => page.evaluate(() => (window as any).jazu_computes_snapshot?.selected)).toBe(selected)
    await page.locator("#head_menu > summary").evaluate((el: HTMLElement) => { const menu = el.parentElement as HTMLDetailsElement; if (!menu.open) el.click() })
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').evaluate((el: HTMLElement) => { if (!(el.parentElement as HTMLDetailsElement).open) el.click() })
    await expect(page.locator(`[data-compute-id="vfs"] [data-compute-id="${selected}"]`)).toHaveCount(1)
    await page.locator("#head_new").click()
    const restoredAddress = page.locator(".desk_wbox:visible .desk_wbox_head_path").last()
    await restoredAddress.fill("file:///home/user/child-overlay.txt"); await restoredAddress.press("Enter")
    await expect(page.locator(".desk_wbox:visible .desk_wbox_body_text_input").last()).toHaveValue("child bytes")
})

test("New Compute makes an independent instance when computer focus is cleared", async ({ page }) => {
    await page.goto("/desk")
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    await page.locator('[data-compute-id="vfs"] > details > summary').click()
    await page.locator('[data-options-for="desk:computes"]').getByRole("button", { name: "Compute", exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as any).jazu_computes_snapshot?.selected)).not.toBe("vfs")
    const selected = await page.evaluate(() => (window as any).jazu_computes_snapshot.selected)
    await expect(page.locator(`[data-compute-id="${selected}"]`)).toHaveCount(1)
    await expect(page.locator(`[data-compute-id="vfs"] [data-compute-id="${selected}"]`)).toHaveCount(0)
})

test("browser clients discover the authenticated Host Computer and receive streamed sites", async ({ page }) => {
    const messages: any[] = []
    let socket: any, jpeg: Buffer | undefined, watched: number | undefined
    const frame = (id: number) => {
        if (!jpeg) { watched = id; return }
        const bytes = Buffer.alloc(5 + jpeg.length); bytes[0] = 1; bytes.writeUInt32BE(id, 1); jpeg.copy(bytes, 5); socket.send(bytes)
    }
    await page.route("**/api/_/server", route => route.fulfill({ json: { online: true, owner: true, local_host: true, stale: false, snapshot: null } }))
    await page.routeWebSocket("**/api/_/server/ws*", route => {
        socket = route
        const send = (message: object) => route.send(JSON.stringify(message))
        route.send(JSON.stringify({ t: "welcome", peer: "owner", node: "personal", online: true }))
        route.onMessage(raw => {
            if (raw === "ping") return route.send("pong")
            const message = JSON.parse(String(raw)); messages.push(message)
            if (message.t === "auto_state") {
                send({ t: "host_info", info: { platform: "linux", home: "/", root: "/", user: "tester", hostname: "hosted-test", layout: "directory", wm: null, audio: false, input: false, views: false, agent: true } })
                send({ t: "auto_state", scripts: [] }); send({ t: "windows", windows: [] })
            }
            if (message.t === "fs") send({ t: "fs_ok", id: message.id, result: message.op === "list" ? { op: "list", entries: [] } : { op: "stat", stat: { kind: "dir", size: 0, mtime: 0, mode: 0o755, writable: true } } })
            if (message.t === "site_open") send({ t: "window_added", window: { id: 42, script: `site:${message.key}`, title: "Hosted site", url: message.url, icon: "", width: 640, height: 480, devtools: null } })
            if (message.t === "feed_watch" && typeof message.id === "number") frame(message.id)
        })
    })
    await page.goto("/desk")
    await expect.poll(() => page.evaluate(() => (window as any).jazu_computes_snapshot?.list.some((compute: any) => compute.id === "host-computer"))).toBe(true)
    await expect(page.locator(".desk")).toHaveAttribute("data-compute", "host-computer")
    jpeg = await page.screenshot({ type: "jpeg" })
    await page.locator("#head_new").click()
    const address = page.locator(".desk_wbox:visible .desk_wbox_head_path").first()
    await address.fill("https://example.test/"); await address.press("Enter")
    await expect.poll(() => messages.some(message => message.t === "site_open")).toBe(true)
    await expect.poll(() => messages.some(message => message.t === "feed_watch" && message.id === 42)).toBe(true)
    if (watched !== undefined) frame(watched)
    await expect(page.locator(".desk_wbox:visible .server_site_canvas")).toBeVisible()
    await expect(page.locator(".server_site_native, .desk_wbox:visible iframe")).toHaveCount(0)
    await page.reload()
    await expect.poll(() => page.evaluate(() => (window as any).jazu_computes_snapshot?.list.some((compute: any) => compute.id === "host-computer"))).toBe(true)
})
