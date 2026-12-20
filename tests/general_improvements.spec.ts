import { test, expect } from "./desk_fixture.ts"

test("Sites navigation retains the landscape menu and marks the current page", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/")
    await page.locator("#head_menu > summary").click()
    const sites = page.locator('.desk_side_page[data-path="site:pages"]')
    await sites.locator('a[href*="/privacy/"]').click()
    await expect(page).toHaveURL(/\/privacy\/?$/)
    await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
    await expect(page.locator("#head_menu")).toHaveAttribute("open", "")
    const current = sites.locator('a[aria-current="page"]')
    await expect(current).toHaveAttribute("href", /\/privacy\//)
    await expect(current.locator("xpath=ancestor::*[contains(@class,'desk_side_item_head')]")).toHaveAttribute("data-selected", "")
    await page.setViewportSize({ width: 585, height: 867 })
    await sites.locator('a[href*="/sitemap/"]').click()
    await expect(page).toHaveURL(/\/sitemap\/?$/)
    await expect(page.locator("#head_menu")).not.toHaveAttribute("open", "")
})

test("shared menu trees expose dashed guides aligned with child dots", async ({ page }) => {
    await page.goto("/")
    await page.locator("#head_menu > summary").click()
    const sites = page.locator('.desk_side_page[data-path="site:pages"]')
    const child = sites.locator('.desk_side_item_sub > li > .desk_side_item > details > summary').first()
    await child.evaluate(head => { for (let el = head.parentElement; el; el = el.parentElement) if (el instanceof HTMLDetailsElement) el.open = true })
    const guide = await child.evaluate(head => {
        const list = head.closest("ul")!, icon = head.querySelector(".desk_side_item_icon")!, dot = getComputedStyle(icon, "::before"), paint = getComputedStyle(head, "::before")
        return { line: list.getBoundingClientRect().left, dot: icon.getBoundingClientRect().left + parseFloat(dot.left) + parseFloat(dot.width) / 2, style: getComputedStyle(list).borderLeftStyle, paint: parseFloat(paint.left) }
    })
    expect(guide.style).toBe("dashed")
    expect(Math.abs(guide.line - guide.dot)).toBeLessThan(2)
    expect(guide.paint).toBeGreaterThan(2)
    await page.screenshot({ path: ".cache/menu-tree-guides.png" })
})

test("Versions graph connects vertically and wraps commit subjects", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" })
    const oid = (n: string) => n.repeat(40)
    const timestamp = Date.UTC(2026, 11, 18, 9) / 1000
    await page.route('**/assets/fs/public.json', async route => {
        const response = await route.fetch(), manifest = await response.json()
        manifest.directories.push('/srv/projects/stesis/.git')
        await route.fulfill({ response, json: manifest })
    })
    await page.route('https://repo.jasouza.com/stesis/_/**', route => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: route.request().url().includes('/refs') ? { refs: [{ name: 'refs/heads/main', hash: oid('f') }] } : { commits: [
        { id: oid('f'), parents: [oid('d'), oid('e')], timestamp, subject: 'fix: keep a long descriptive commit subject readable in the version history map' },
        { id: oid('d'), parents: [oid('a')], timestamp: timestamp - 3600, subject: 'fix: align menu guides' },
        { id: oid('e'), parents: [oid('a')], timestamp: timestamp - 7200, subject: 'feat: compact version cards' },
        { id: oid('a'), parents: [], timestamp: timestamp - 86400, subject: 'Initial commit' },
    ] } }))
    await page.goto('/projects/stesis')
    if (!await page.locator('#head_menu').evaluate(el => el.hasAttribute('open'))) await page.locator('#head_menu > summary').click()
    await page.locator('.desk_side_tabs_drop[data-path="file:///"] > summary').click()
    for (const path of ['/srv', '/srv/projects']) {
        const box = page.locator(`.desk_side_page[data-path="file:///"] .desk_side_item[data-path="${path}"] > details`)
        if (!await box.evaluate(el => (el as HTMLDetailsElement).open)) await box.locator(':scope > summary').click()
    }
    await page.locator('.desk_side_item[data-path="/srv/projects/stesis"] > details > summary').click()
    await page.locator('[data-menu-kind="versions"]:not([hidden]) summary').click()
    await expect(page.locator('.desk_side_page[data-version-url] .version_entries .desk_side_item')).toHaveCount(4)
    if (await page.locator('.desk').getAttribute('data-display-mode') !== 'map') await page.locator('.desk_side_mode').click()
    const map = page.locator('.desk_map_view[data-map-kind="versions"]')
    await expect(map.locator('[data-map-id]')).toHaveCount(4)
    const path = map.locator('.desk_map_edges path[marker-end]')
    await expect(path).toHaveCount(4)
    const points = (await path.first().getAttribute('d'))!.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
    expect(points[0]).toBe(points[2])
    expect(points[1]).toBeGreaterThan(points[3])
    await expect(map.locator('.desk_map_node_name').first()).toHaveCSS('white-space', 'normal')
    await expect(map.locator('.desk_version_hash').first()).toHaveText('ffffffff')
    await expect(map.locator('.desk_version_hash').first()).toHaveAttribute('title', oid('f'))
    await expect(map.locator('.desk_version_date').first()).toHaveAttribute('datetime', '2026-12-18T09:00:00.000Z')
    await expect(map.locator('.desk_map_node_name').first()).toHaveText('fix: keep a long descriptive commit subject readable in the version history map')
    expect((await map.locator('[data-map-id]').nth(1).boundingBox())!.height).toBeLessThan(85)
    for (const data of await path.evaluateAll(paths => paths.map(path => path.getAttribute('d')!))) {
        const values = data.match(/-?\d+(?:\.\d+)?/g)!.map(Number), xs = values.filter((_, i) => i % 2 === 0)
        expect(Math.max(...xs)).toBeLessThanOrEqual(Math.max(xs[0], xs.at(-1)!))
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(Math.min(xs[0], xs.at(-1)!))
    }
    const first = await map.locator('[data-map-id]').first().boundingBox(), branch = await map.locator(`[data-map-id="${oid('e')}"]`).boundingBox()
    expect(branch!.x - first!.x - first!.width).toBeLessThan(50)
    await expect(map.locator('.desk_map_node_info').first()).toHaveText('main')
    const badge = await map.locator('.desk_map_node_info').first().boundingBox()
    expect(badge!.height).toBeLessThan(30)
    expect(badge!.y + badge!.height).toBeLessThan(first!.y + first!.height)
    await page.screenshot({ path: '.cache/versions-vertical.png' })
    await page.emulateMedia({ colorScheme: "light" })
    await expect(map.locator('.desk_version_date').first()).toBeVisible()
    await page.screenshot({ path: '.cache/versions-compact-light.png' })
})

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
    const child = page.locator(`[data-compute-id="vfs"] [data-compute-id="${selected}"]`)
    await expect(child).toHaveCSS("margin-inline-start", "0px")
    expect(await child.locator(':scope > details > summary .desk_side_item_icon').evaluate(icon => {
        const dot = getComputedStyle(icon, "::before"), list = icon.closest("ul")!
        return Math.abs(icon.getBoundingClientRect().left + parseFloat(dot.left) + parseFloat(dot.width) / 2 - list.getBoundingClientRect().left)
    })).toBeLessThan(2)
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

test("signed-in Overview keeps its editable document after asynchronous loading and navigation", async ({ page }) => {
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: { email: 'jason@localhost', name: 'jason', role: 'owner' }, csrf: 'test', host_login: true, google_enabled: false } }))
    await page.route('**/api/_/editor*', route => route.fulfill({ json: { data: { editable: true, revision: 'test', name: 'Editable project', blocks: [{ tag: 'point', attrs: { name: 'Editable point' }, text: '', children: [{ tag: 'p', attrs: {}, text: 'Editable content', children: [] }] }] } } }))
    await page.goto('/')
    await page.evaluate(() => { const link = document.createElement('a'); link.href = '/projects/jazu'; document.body.append(link); link.click(); link.remove() })
    await expect(page).toHaveURL(/\/projects\/jazu\/?$/, { timeout: 45000 })
    await expect(page.locator('#main-content')).not.toHaveAttribute('inert', '')
    if (await page.locator('#head_menu').getAttribute('open') === null) await page.locator('#head_menu > summary').click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
    const overview = page.locator('.desk_overview')
    await expect(overview.getByText('Editable content', { exact: true })).toBeVisible()
    await overview.getByText('Editable content', { exact: true }).click()
    await expect(overview.locator('[contenteditable="true"]')).toBeVisible()
})
