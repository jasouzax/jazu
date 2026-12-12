import { test, expect, type Page } from "./desk_fixture.ts"
import { parseHTML } from "linkedom"
test.use({ serviceWorkers: "block" })

async function menu(page: Page, path = "file:///") {
    if (!await page.locator("#head_menu").evaluate(node => node.hasAttribute("open"))) await page.locator("#head_menu > summary").click()
    const tab = page.locator(`.desk_side_tabs_drop[data-path="${path}"]`)
    if (!await tab.evaluate(node => node.hasAttribute("open"))) await tab.locator("summary").click()
}

test("skip link is first, menus group pages, and click-away allows the same click to act", async ({ page }) => {
    await page.goto("/desk")
    await page.keyboard.press("Tab"); await expect(page.locator("#head_skip")).toBeFocused()
    await page.locator("#head_div > summary").click()
    const groups = await page.locator("#head_div [data-nav-group]").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-nav-group")))
    expect(groups).toEqual([...groups].sort((a, b) => ["main", "public", "personal"].indexOf(a!) - ["main", "public", "personal"].indexOf(b!)))
    await page.locator("#head_menu > summary").click()
    await expect(page.locator("#head_div")).not.toHaveAttribute("open", "")
    await expect(page.locator("#head_menu")).toHaveAttribute("open", "")
    await expect(page.locator('#head_tabs [data-desk-tab] > span[aria-hidden]')).not.toBeEmpty()
})

test("menu tabs and tools fit narrow widths and filesystem creation follows the picked computer", async ({ page }) => {
    await page.goto("/desk"); await menu(page, "desk:computes")
    const computer = page.locator('[data-compute-id="vfs"]')
    await computer.locator(":scope > details > summary").click()
    await page.locator('[data-options-for="desk:computes"]').getByRole("button", { name: "Filesystem", exact: true }).click()
    await expect(computer.locator('[data-compute-id]')).toHaveCount(1)
    await page.keyboard.press("Enter")
    await expect(computer.getByRole("button", { name: "Unmount", exact: true })).toBeVisible()
    await expect(computer.getByText("Mounted in", { exact: false })).toHaveCount(0)
    const tabs = page.locator(".desk_side_tabs_ul")
    expect(await tabs.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    await expect(tabs).toHaveAttribute("data-labels", /active|none/)
    const bar = page.locator('[data-options-for="desk:computes"]')
    await expect(bar).toHaveAttribute("data-compact", /labels|unavailable/)
    expect(await bar.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    await page.screenshot({ path: ".cache/qa-review-00/menus.png" })
})

test("available width collapses tiles, and a narrow tile gets its own address row", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 900 }); await page.goto("/desk")
    await page.keyboard.press("Control+Enter"); await menu(page)
    await expect(page.locator("#desk")).toHaveAttribute("data-constrained", "")
    await expect(page.locator(".desk > .desk_wbox:visible")).toHaveCount(1)
    expect(Math.abs((await page.locator(".desk_side").boundingBox())!.y - (await page.locator("#desk").boundingBox())!.y)).toBeLessThan(2)
    await page.screenshot({ path: ".cache/qa-review-00/constrained.png" })
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator("#desk")).not.toHaveAttribute("data-constrained", "")
    await expect(page.locator(".desk > .desk_wbox:visible")).toHaveCount(2)
    const geometry = await page.locator(".desk_wbox:visible").first().evaluate(node => {
        const address = node.querySelector(".desk_wbox_head_address")!.getBoundingClientRect(), mime = node.querySelector(".desk_wbox_head_mime")!.getBoundingClientRect()
        return { address: address.top, mime: mime.bottom }
    })
    expect(geometry.address).toBeGreaterThanOrEqual(geometry.mime - 1)
    await page.screenshot({ path: ".cache/qa-review-00/windows.png" })
})

test("PNG preset names survive uploads, accepts PNG, focuses output, and restores output settings", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/desk/png-to-jpeg")
    const parent = page.locator(".desk_wbox").first(), child = page.locator(".desk_wbox").nth(1)
    await expect(parent).toBeVisible(); await expect(page.locator('#head_tabs [data-desk-tab="1"]')).toHaveAttribute("title", "PNG File")
    await expect(parent.locator('input[type="file"]')).toHaveAttribute("accept", "image/png,.png")
    await expect(parent.getByRole("button", { name: "Upload", exact: true })).toBeVisible()
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = 20; return canvas.toDataURL().split(",")[1] })
    await parent.locator('input[type="file"]').setInputFiles({ name: "chosen.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") })
    await expect(child).toBeVisible(); await expect(child.locator("img")).toBeVisible()
    await expect(page.locator('#head_tabs [data-desk-tab="2"]')).toHaveAttribute("title", "JPEG File")
    await page.locator('#head_tabs [data-desk-tab="1"]').click(); await menu(page, "desk:conversion")
    await expect(page.locator('.desk_side_tabs_drop[data-path="desk:conversion"]')).toHaveAttribute("open", "")
    await expect(page.locator('#head_tabs [data-desk-tab="2"]')).toHaveAttribute("aria-current", "location")
})

async function map_fixture(page: Page) {
    await page.route(/\/desk\/?$/, async route => {
        const response = await route.fetch(), { document } = parseHTML(await response.text()), map = document.querySelector(".desk_map")!
        map.removeAttribute("data-map-auto"); map.setAttribute("data-map-kind", "overview"); map.setAttribute("data-map-storage", "/home/user/qa-map.json")
        map.replaceChildren()
        const node = document.createElement("li"); node.setAttribute("data-map-node", "a")
        const label = document.createElement("span"); label.className = "desk_map_label"
        const icon = document.createElement("img"); icon.className = "desk_map_icon"; icon.setAttribute("src", "/qa-animated.svg")
        const name = document.createElement("span"); name.className = "desk_map_name"; name.textContent = "Animated"
        label.append(icon, name); node.append(label); map.append(node)
        await route.fulfill({ response, body: document.toString() })
    })
    await page.route("**/qa-animated.svg", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle r="5" cx="10" cy="10"><animate attributeName="r" values="3;7;3" dur="2s" repeatCount="indefinite"/></circle></svg>' }))
    await page.goto("/desk")
    await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory(), writer = await (await root.getFileHandle("qa-map.json", { create: true })).createWritable()
        await writer.write(JSON.stringify({ version: 1, positions: { a: { x: 40, y: 100, width: 160, height: 80 } }, routes: {}, decorations: ["a", "b", "c"].map((id, i) => ({ id, kind: "rectangle", x: 300 + i * 80, y: 300, width: 40, height: 40, text: "", color: "primary", border: "primary", fill: false })) })); await writer.close()
    })
    await page.reload(); await menu(page); await page.locator(".desk_side_mode").click()
    await expect(page.getByRole("button", { name: "Edit map", exact: true })).toBeEnabled()
    await page.getByRole("button", { name: "Edit map", exact: true }).click()
}

test("map navigation preserves file bytes and animated nodes, and group Delete removes decorations", async ({ page }) => {
    await map_fixture(page)
    const raw = () => page.evaluate(async () => { const file = await (await (await navigator.storage.getDirectory()).getFileHandle("qa-map.json")).getFile(); return [await file.text(), file.lastModified] })
    const before = await raw()
    await page.locator('[data-map-id="a"] img').evaluate(node => (window as any).qaImage = node)
    const surface = page.locator(".desk_map_surface"), rect = (await surface.boundingBox())!
    await page.mouse.move(rect.x + 650, rect.y + 200); await page.mouse.down(); await page.mouse.move(rect.x + 680, rect.y + 230); await page.mouse.up()
    await page.locator('[data-map-action="in"]').click()
    await expect(page.getByRole("button", { name: "View map", exact: true })).toBeEnabled()
    expect(await raw()).toEqual(before)
    expect(await page.locator('[data-map-id="a"] img').evaluate(node => node === (window as any).qaImage)).toBe(true)
    await page.locator('[data-map-action="reset"]').click()
    await page.keyboard.down("Shift"); await page.mouse.move(rect.x + 280, rect.y + 280); await page.mouse.down(); await page.mouse.move(rect.x + 590, rect.y + 360); await page.mouse.up(); await page.keyboard.up("Shift")
    await expect(page.locator('[data-map-action="delete"]')).toBeEnabled()
    await surface.focus(); await page.keyboard.press("Delete")
    await expect(page.locator(".desk_map_decoration")).toHaveCount(0)
})

test("Files selection and map directory stay synchronized", async ({ page }) => {
    await page.goto("/desk")
    await page.evaluate(async () => { const writer = await (await (await navigator.storage.getDirectory()).getFileHandle("active.txt", { create: true })).createWritable(); await writer.write("selected from map"); await writer.close() })
    await page.reload(); await menu(page); await page.locator(".desk_side_mode").click()
    await expect(page.locator('.desk_side_item[data-path="/home/user"] > details > summary')).toHaveAttribute("data-focused", "")
    await page.locator('[data-map-id="file:/home/user/active.txt"] .desk_map_node_name').click()
    await expect(page.locator('.desk_side_item[data-path="/home/user/active.txt"] > details > summary')).toHaveAttribute("data-focused", "")
    await page.locator(".desk_side_mode").click()
    await expect(page.locator('.desk_side_item[data-path="/home/user/active.txt"] > details > summary')).toHaveAttribute("data-focused", "")
    await page.locator('.desk_side_item[data-path="/tmp"] > details > summary').click()
    await expect(page.locator(".desk_map_breadcrumbs")).toContainText("tmp/")
    await page.locator(".desk_map_breadcrumbs").getByRole("button", { name: "/", exact: true }).click()
    await expect(page.locator('.desk_side_item[data-path="/"] > details > summary')).toHaveAttribute("data-focused", "")
})

test("expertise dots never overlap arrows, skills wrap and search timeline compacts", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/#expertise")
    const dots = page.locator(".expertise_dots"), nav = page.locator(".expertise_nav")
    expect((await dots.boundingBox())!.y + (await dots.boundingBox())!.height).toBeLessThanOrEqual((await nav.boundingBox())!.y + 1)
    const skills = page.locator(".slide:visible .slide_skills").first()
    expect(await skills.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    await page.goto("/?search=hypro#expertise")
    const timeline = page.locator(".expertise_tl")
    expect((await timeline.boundingBox())!.height).toBeLessThan(240)
    await page.screenshot({ path: ".cache/qa-review-00/expertise-search.png" })
})

test("expertise expanded filters release their height on another tab and short cards show metadata", async ({ page }) => {
    await page.goto("/#web-app")
    const more = page.locator('.stackset.st_web-app .more')
    await more.click()
    const expanded = (await page.locator(".expertise_stacks").boundingBox())!.height
    await page.locator('.expertise_head a[href="#ai-ml"]').click()
    await expect.poll(async () => (await page.locator(".expertise_stacks").boundingBox())!.height).toBeLessThan(expanded)
    await page.setViewportSize({ width: 1100, height: 450 })
    await page.goto("/#expertise")
    const track = page.locator(".expertise_track")
    await track.evaluate(node => (node as HTMLElement).style.height = "100px")
    const slide = page.locator(".slide:visible").first()
    await expect(slide.locator(".slide_top")).toBeVisible()
    await expect(slide.locator(".slide_variations")).toBeHidden()
})

test("slideshow advances automatically and stops after interaction", async ({ page }) => {
    await page.goto("/#expertise")
    await expect.poll(() => page.evaluate(() => location.hash), { timeout: 10000 }).not.toBe("#expertise")
    await page.locator(".expertise_nav .nav_next").click()
    const hash = await page.evaluate(() => location.hash)
    await page.waitForTimeout(6500)
    expect(await page.evaluate(() => location.hash)).toBe(hash)
})

test("portrait scrolling stays in place and menu geometry is shared by each theme", async ({ page }) => {
    test.setTimeout(120000)
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/desk")
    await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); for (let i = 0; i < 60; i++) await root.getFileHandle(`scroll-${i}.txt`, { create: true }) })
    await page.reload(); await menu(page)
    await expect(page.locator("html")).toHaveCSS("scroll-snap-type", "none")
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeGreaterThan(500)
    const width = await page.evaluate(() => document.documentElement.clientWidth)
    await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }))
    const top = await page.evaluate(() => scrollY)
    expect(top).toBeGreaterThan(100)
    await page.evaluate(async () => { await (await navigator.storage.getDirectory()).getFileHandle("scroll-new.txt", { create: true }) })
    await page.waitForTimeout(1800)
    expect(await page.evaluate(() => scrollY)).toBe(top)
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
    await page.locator("#head_menu > summary").click()
    expect(await page.evaluate(() => document.documentElement.clientWidth)).toBe(width)
    for (const theme of ["default", "memory", "fresh"]) {
        await page.locator("#head_theme > summary").click(); await page.locator(`label[for="theme_name_${theme}"]`).click()
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
        if (await page.locator("#head_theme").evaluate(node => node.hasAttribute("open"))) await page.locator("#head_theme > summary").click()
        await menu(page, "desk:computes")
        expect(await page.locator(".desk_side_tabs_ul").evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
        const tree = page.locator('.desk_computes_menu .desk_side_item_sub .desk_side_item').first()
        await expect(tree).toHaveCSS("margin-left", "0px")
        await page.screenshot({ path: `.cache/qa-review-00/menu-${theme}.png` })
        await menu(page, "desk:windows")
        const selected = page.locator('.desk_window_entry > details > summary[data-selected]').first()
        await expect(selected).toBeVisible()
        expect(await selected.evaluate(node => getComputedStyle(node, "::before").boxShadow)).not.toBe("none")
    }
})

test("no-JavaScript fallback retains navigable slides, wrapped skills and the themed globe", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, colorScheme: "dark", viewport: { width: 390, height: 844 }, serviceWorkers: "block" })
    const page = await context.newPage()
    await page.goto("http://127.0.0.1:8125/#expertise")
    await expect(page.locator(".expertise_dots")).toBeVisible()
    const dots = (await page.locator(".expertise_dots").boundingBox())!
    for (const arrow of await page.locator(".expertise_track .arrow:visible").all()) {
        const rect = (await arrow.boundingBox())!
        expect(rect.y + rect.height <= dots.y + 1 || rect.y >= dots.y + dots.height - 1).toBe(true)
    }
    await page.screenshot({ path: ".cache/qa-review-00/no-js-expertise.png" })
    await page.setViewportSize({ width: 1440, height: 900 }); await page.goto("http://127.0.0.1:8125/")
    await expect(page.locator(".background_globe")).toBeVisible()
    await page.screenshot({ path: ".cache/qa-review-00/no-js-background.png" })
    await context.close()
})
