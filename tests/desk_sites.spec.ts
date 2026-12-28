import { page_pathname } from "../shared/site_url.ts"
import { test, expect } from "./desk_fixture.ts"

for (const portrait of [false, true]) test(`Sites navigation preserves disclosure and ${portrait ? 'slides the portrait drawer away' : 'keeps the landscape menu and keyboard focus'}`, async ({ page }) => {
    if (portrait) await page.setViewportSize({ width: 390, height: 900 })
    await page.goto('/privacy')
    const menu = page.locator('#head_menu')
    if (!await menu.evaluate(node => (node as HTMLDetailsElement).open)) await menu.locator(':scope > summary').click()
    const sites = page.locator('.desk_side_page[data-path="site:pages"]')
    const projects = sites.locator('[data-entry-id="site:/projects"] > details')
    const summary = projects.locator(':scope > summary')
    let requested = false, release!: () => void
    const pending = new Promise<void>(done => { release = done })
    await page.route('**/projects/index.json', async route => { requested = true; await pending; await route.continue() })
    try {
        await summary.focus()
        await summary.press('Space')
        await expect(projects).toHaveAttribute('open', '')
        await expect(page).toHaveURL(/\/privacy\/?$/)
        await summary.press('Space')
        await expect(projects).not.toHaveAttribute('open', '')
        await summary.press('Enter')
        await expect(projects).toHaveAttribute('open', '')
        await expect.poll(() => requested).toBe(true)
        await expect(page.locator('html')).toHaveAttribute('data-spa', '')
        if (portrait) {
            await expect(menu).not.toHaveAttribute('open', '')
            await expect.poll(() => page.locator('.desk_side').evaluate(side => side.getBoundingClientRect().left)).toBeGreaterThan(350)
        } else {
            await expect(summary).toBeFocused()
            await expect(page.locator('#page_skeleton')).toBeAttached()
            expect(await summary.evaluate(node => {
                for (let parent: Element | null = node; parent; parent = parent.parentElement) {
                    const style = getComputedStyle(parent)
                    if (style.visibility === 'hidden' || style.maskImage !== 'none' || style.opacity === '0' || parent.hasAttribute('inert')) return false
                }
                return true
            })).toBe(true)
            // The visitor can continue browsing while the requested page is downloading.
            await summary.press('ArrowDown')
        }
        const focused_entry = await page.evaluate(() => (document.activeElement?.closest('.desk_side_item') as HTMLElement)?.dataset.entryId)
        release()
        await expect(page).toHaveURL(/\/projects\/?$/)
        await expect(page.locator('html')).not.toHaveAttribute('data-spa', '')
        await expect(projects).toHaveAttribute('open', '')
        if (portrait) await expect(page.locator('#main-content')).toBeFocused()
        else {
            await expect(menu).toHaveAttribute('open', '')
            await expect(sites.locator(`[data-entry-id="${focused_entry}"] > details > summary`)).toBeFocused()
            await page.keyboard.press('Tab')
            await page.keyboard.press('Shift+Tab')
            await expect(sites.locator(`[data-entry-id="${focused_entry}"] > details > summary`)).toBeFocused()
        }
    } finally { release() }
})

test("Sites stays visible and focused while destination styles load", async ({ page }) => {
    await page.goto('/privacy')
    const menu = page.locator('#head_menu')
    if (!await menu.evaluate(node => (node as HTMLDetailsElement).open)) await menu.locator(':scope > summary').click()
    let release!: () => void
    const pending = new Promise<void>(done => { release = done })
    await page.route('**/sites-focus.css', async route => { await pending; await route.fulfill({ contentType: 'text/css', body: ':root {}' }) })
    await page.route('**/sitemap/index.json', async route => {
        const response = await route.fetch(), payload = await response.json()
        payload.styles = [...(payload.styles ?? []), { href: '/sites-focus.css', media: 'all' }]
        await route.fulfill({ response, json: payload })
    })
    await page.evaluate(() => {
        (window as any).sites_loading = new Promise(resolve => {
            const observer = new MutationObserver(() => {
                if (document.documentElement.dataset.skeleton !== 'loading') return
                const side = document.querySelector<HTMLElement>('.desk_side')!
                resolve({ visible: getComputedStyle(side).visibility, inert: !!side.closest('[inert]'), focused: (document.activeElement?.closest('.desk_side_item') as HTMLElement)?.dataset.entryId,
                    placeholders: document.querySelectorAll('[data-skeleton-group^="menu-"]').length })
                observer.disconnect()
            })
            observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skeleton'] })
        })
    })
    const link = page.locator('[data-entry-id="site:/sitemap"] > details > summary a')
    try {
        await link.click()
        expect(await page.evaluate(() => (window as any).sites_loading)).toEqual({ visible: 'visible', inert: false, focused: 'site:/sitemap', placeholders: 0 })
        release()
        await expect(page.locator('html')).not.toHaveAttribute('data-spa', '')
        await expect(link).toBeFocused()
    } finally { release() }
})

test("every page opens Sites, discards untouched windows across navigation and restores its map", async ({ page }) => {
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message))
    await page.goto("/")
    await expect(page.locator("#desk")).toHaveAttribute("data-display-mode", "map")
    await expect(page.locator(".desk_site_map #home")).toBeVisible()
    await expect(page.locator('.desk_side_tabs_drop[data-path="site:pages"]')).toHaveAttribute("open", "")
    await page.locator("#head_new").click()
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(1)
    await expect(page.locator(".desk_site_map")).toBeHidden()
    const id = await page.locator(".desk > .desk_wbox").getAttribute("id")
    await page.locator("#head_mini").click()
    await expect(page.locator(".desk_site_map")).toBeVisible()
    const menu = page.locator("#head_menu"); if (!await menu.evaluate(node => (node as HTMLDetailsElement).open)) await menu.locator(":scope > summary").click()
    await page.locator(".desk_side_mode").click()
    await expect(page.locator(".desk_site_map")).toBeHidden()
    await expect(page.locator(".desk > .desk_wbox:visible")).toHaveCount(0)
    await page.locator(".desk_side_mode").click()
    await page.evaluate(() => { const link = document.createElement("a"); link.href = "/privacy"; document.body.append(link); link.click(); link.remove() })
    await expect(page).toHaveURL(/\/privacy$/, { timeout: 30000 })
    await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", "/privacy")
    await expect(page.locator(`#${id}`)).toHaveCount(0)
    const current = new URL((await page.locator('.desk_side_page[data-path="site:pages"] a[aria-current="page"]').getAttribute("href"))!, page.url())
    expect(current.origin).toBe(new URL(page.url()).origin)
    expect(page_pathname(current.pathname)).toBe("/privacy")
    await page.locator("#head_new").click()
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(1)
    await page.locator("#head_exit").click()
    await expect(page.locator(".desk_site_map")).toBeVisible()
    expect(errors).toEqual([])
})

test("Desktop navigation replaces static window tabs with usable live tabs", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 })
    await page.goto("/desk")
    const verify_tabs = async () => {
        await expect(page.locator(".desk > .desk_wbox")).toHaveCount(1)
        await expect(page.locator("#head_tabs > a")).toHaveCount(1)
        const tab = page.locator("#head_tabs > a[data-desk-tab]")
        await expect(tab).toHaveCount(1)
        const href = await tab.getAttribute("href")
        // Network desks start with their map visible; the live tab must open its preset.
        if (await page.locator("#desk").getAttribute("data-display-mode") === "map") await tab.click()
        await expect(page.locator(href!)).toBeVisible()
        await tab.click()
        await expect(page.locator(href!)).toBeHidden()
        await tab.click()
        await expect(page.locator(href!)).toBeVisible()
    }
    await verify_tabs()
    for (const path of ["/privacy", "/desk", "/", "/desk"]) {
        await page.evaluate(path => { const link = document.createElement("a"); link.href = path; document.body.append(link); link.click(); link.remove() }, path)
        await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", path)
        await expect(page.locator("html")).not.toHaveAttribute("data-spa", "")
        if (path === "/desk") await verify_tabs()
    }
})

test("menus follow resource conditions and Rooms can open on Privacy", async ({ page }) => {
    await page.goto("/privacy")
    const visible = () => page.locator(".desk_side_tabs_ul > li:not([hidden])").evaluateAll(items => items.map(item => (item as HTMLElement).dataset.menuKind))
    await expect.poll(visible).toEqual(["sites", "rooms", "computes", "files"])
    const menu = page.locator("#head_menu"); if (!await menu.getAttribute("open")) await menu.locator("summary").click()
    await page.locator('.desk_side_tabs_drop[data-path^="im:"] > summary').click()
    await page.getByRole("button", { name: "Message owner", exact: true }).click()
    await expect(page.locator(".desk_messages")).toBeVisible()
    await expect(page.getByText("Messages are available only", { exact: false })).toHaveCount(0)
    await expect.poll(visible).toContain("windows")
})

test("owner edits hero and expertise blocks while visitor tools remain hidden", async ({ page }) => {
    await page.route("**/api/_/session*", route => route.fulfill({ json: { user: { email: "owner@example.com", name: "Owner", role: "owner" }, csrf: "test", google_enabled: false } }))
    let edit: any
    await page.route("**/api/_/editor", route => {
        const body = route.request().postDataJSON()
        if (body.action === "read") return route.fulfill({ json: { data: { editable: true, revision: "r1", name: "Portfolio", info: "Description", blocks: [{ tag: "hero", attrs: { name: "Title", info: "Paragraph" }, text: "", children: [] }, { tag: "expertise", attrs: {}, text: "", children: [] }] } } })
        edit = body; return route.fulfill({ json: { data: { commit: "saved" } } })
    })
    await page.goto("/")
    await page.locator(".site_foot_editor").getByRole("button", { name: "Edit", exact: true }).click()
    await expect(page.locator("html")).toHaveCSS("scroll-snap-type", "none")
    await page.locator(".desk_site_editor").getByLabel("Title", { exact: true }).fill("Updated title")
    await page.locator(".desk_site_editor").getByRole("button", { name: "Add skill", exact: true }).click()
    const skill = page.locator(".desk_site_editor fieldset").filter({ has: page.locator("legend", { hasText: /^skill$/ }) }).last()
    await skill.getByLabel("name", { exact: true }).fill("Systems")
    await page.locator(".site_foot_editor").getByRole("button", { name: "Save", exact: true }).click()
    await expect.poll(() => edit?.blocks[0].attrs.name).toBe("Updated title")
    expect(edit.blocks[1].children[0].attrs.name).toBe("Systems")
    expect(edit.revision).toBe("r1")
})

test("tool routes add their own windows without losing an existing draft", async ({ page }) => {
    test.setTimeout(90000)
    await page.goto("/")
    await page.locator("#head_new").click()
    const original = page.locator(".desk > .desk_wbox").first(), id = await original.getAttribute("id")
    await original.locator('input[type="file"]').first().setInputFiles({ name: "draft.txt", mimeType: "text/plain", buffer: Buffer.from("Original") })
    await original.locator("textarea.desk_wbox_body_text_input").fill("Unsaved draft")
    await page.evaluate(() => { const link = document.createElement("a"); link.href = "/desk/png-to-jpeg"; document.body.append(link); link.click(); link.remove() })
    await expect(page).toHaveURL(/\/desk\/png-to-jpeg$/, { timeout: 30000 })
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(3)
    await expect(page.locator(".desk > .desk_wbox:visible")).toHaveCount(2)
    await expect(page.locator(`#${id}`)).toBeHidden()
    await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", "/desk/png-to-jpeg")
    await page.locator(`#head_tabs a[href="#${id}"]`).click()
    await expect(page.locator(`#${id} textarea.desk_wbox_body_text_input`)).toHaveValue("Unsaved draft")
})

test("a selected router hides filesystem menus", async ({ page }) => {
    await page.goto("/privacy")
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    await page.locator('[data-options-for="desk:computes"]').getByRole("button", { name: "Router", exact: true }).click()
    await expect(page.locator('.desk_side_tabs_ul > li[data-menu-kind="files"]')).toBeHidden()
    await expect(page.locator('.desk_side_tabs_ul > li[data-menu-kind="sessions"]')).toBeHidden()
})

for (const [path, selector] of [["/", ".landing_resume"], ["/ja", ".rireki"]]) test(`printing ${path} retains the page content while windows cover its map`, async ({ page }) => {
    await page.goto(path)
    await page.locator("#head_new").click()
    await expect(page.locator(".desk_site_map")).toBeHidden()
    await page.emulateMedia({ media: "print" })
    await expect(page.locator(selector)).toBeVisible()
    await expect(page.locator(".desk_side")).toBeHidden()
    await expect(page.locator(".desk > .desk_wbox")).toBeHidden()
    const pdf = await page.pdf({ preferCSSPageSize: true })
    expect(pdf.length).toBeGreaterThan(5000)
    if (path === "/ja") expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(2)
})

test("language navigation updates the retained desktop's menu labels", async ({ page }) => {
    await page.goto("/")
    await page.evaluate(() => { const link = document.createElement("a"); link.href = "/ja"; document.body.append(link); link.click(); link.remove() })
    await expect(page).toHaveURL(/\/ja$/, { timeout: 30000 })
    await page.locator("#head_menu > summary").click()
    await expect(page.locator('.desk_side_tabs_drop[data-path="site:pages"] > summary')).toContainText("サイト")
    await expect(page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary')).toContainText("コンピュート")
    await expect(page.locator('.desk_side_tabs_drop[data-path^="im:"] > summary')).toContainText("ルーム")
})

test("updated content refreshes shared layout and theme assets without discarding windows", async ({ page }) => {
    test.setTimeout(90000)
    await page.goto("/")
    const layout = await page.locator("#layout_css").textContent(), theme_url = await page.locator("#theme_css").getAttribute("href")
    const theme = await (await page.request.get(theme_url!)).text()
    await page.route("**/assets/runtime/editor-layout.css", route => route.fulfill({ contentType: "text/css", body: layout + "\n:root { --editor-layout: updated; }" }))
    await page.route("**/assets/themes/default/editor-theme.css", route => route.fulfill({ contentType: "text/css", body: theme + "\n:root { --editor-theme: updated; }" }))
    // Prepare the rebuilt response before navigation: route.fetch can exceed
    // the SPA's request deadline on a busy machine and trigger a full reload.
    const payload = await (await page.request.get("/privacy/index.json")).json()
    payload.layout_style = "/assets/runtime/editor-layout.css"; payload.theme_styles = { default: "/assets/themes/default/editor-theme.css" }
    await page.route("**/privacy/index.json", route => route.fulfill({ json: payload }))
    await page.locator("#head_new").click()
    await page.locator('.desk > .desk_wbox input[type="file"]').first().setInputFiles({ name: "retained.txt", mimeType: "text/plain", buffer: Buffer.from("Draft") })
    const id = await page.locator(".desk > .desk_wbox").getAttribute("id")
    await page.evaluate(() => { const link = document.createElement("a"); link.href = "/privacy"; document.body.append(link); link.click(); link.remove() })
    await expect(page).toHaveURL(/\/privacy$/, { timeout: 30000 })
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--editor-layout").trim()), { timeout: 30000 }).toBe("updated")
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--editor-theme").trim()), { timeout: 30000 }).toBe("updated")
    await expect(page.locator(`#${id}`)).toHaveCount(1)
})

test("the network preset presents the shared Computes graph through its Sites map", async ({ page }) => {
    await page.goto("/desk/network")
    await expect(page.locator('.desk_side_tabs_drop[data-path="site:pages"]')).toHaveAttribute("open", "")
    await expect(page.locator('.desk_map_view[data-map-kind="computes"]')).toBeVisible()
    await expect(page.locator('.desk_map_view .desk_map_node').first()).toBeVisible()
})

test("Sites and the header share root routes with Events nested separately from Portfolio", async ({ page }) => {
    await page.goto("/")
    const roots = await page.locator('.desk_side_page[data-path="site:pages"] > .desk_side_item').evaluateAll(items => items.map(item => item.getAttribute("data-entry-id")?.slice(5)))
    expect(roots).toEqual(["/", "/privacy", "/sitemap", "/desk", "/server", "/work", "/events", "/blogs", "/projects"])
    expect(await page.locator('#head_div .list_drop_li[data-nav-group] > a').evaluateAll(links => links.map(link => link.getAttribute("href")))).toEqual(roots)
    await expect(page.locator('[data-entry-id="site:/"] .desk_side_item')).toHaveCount(0)
    expect(await page.locator('[data-entry-id="site:/events"] .desk_side_item').count()).toBeGreaterThan(0)
})

test("landscape menu precedes the signature and site sections fill and smoothly scroll within their viewport", async ({ page }) => {
    await page.goto("/")
    const geometry = await page.evaluate(() => {
        const map = document.querySelector<HTMLElement>(".desk_site_map")!, expertise = document.querySelector<HTMLElement>(".expertise")!
        return { menu: document.querySelector("#head_menu")!.getBoundingClientRect().left, signature: document.querySelector("#head_signature")!.getBoundingClientRect().left,
            viewport: innerHeight - document.querySelector("#head")!.getBoundingClientRect().height - document.querySelector(".site_foot")!.getBoundingClientRect().height - parseFloat(getComputedStyle(document.body).marginBottom), section: expertise.getBoundingClientRect().height, width: map.clientWidth, sectionWidth: expertise.getBoundingClientRect().width,
            snap: getComputedStyle(document.documentElement).scrollSnapType, behavior: getComputedStyle(document.documentElement).scrollBehavior, overflow: getComputedStyle(map).overflowY }
    })
    expect(geometry.menu).toBeLessThan(geometry.signature)
    expect(Math.abs(geometry.section - geometry.viewport)).toBeLessThan(2)
    expect(Math.abs(geometry.sectionWidth - geometry.width)).toBeLessThan(2)
    expect(geometry.snap).toBe("y mandatory"); expect(geometry.behavior).toBe("smooth")
    expect(geometry.overflow).toBe("visible")
    const widths = await page.evaluate(() => new Promise<number[]>(resolve => {
        const desk = document.querySelector<HTMLElement>(".desk")!, side = desk.querySelector(".desk_side")!
        ;(document.querySelector("#head_menu > summary") as HTMLElement).click()
        requestAnimationFrame(() => {
            const animation = side.getAnimations()[0]!
            animation.pause(); animation.currentTime = Number(animation.effect!.getTiming().duration) / 2
            const middle = side.getBoundingClientRect().left
            animation.currentTime = 0
            const before = side.getBoundingClientRect().left
            animation.finish()
            resolve([before, middle, side.getBoundingClientRect().left])
        })
    }))
    expect(widths[1]).toBeGreaterThan(widths[0] + 2)
    expect(widths[1]).toBeLessThan(widths[2] - 2)
    await page.evaluate(() => {
        ;(window as any).section_motion = new Promise<number>(resolve => document.querySelector('#head_tabs a[href="#expertise"]')!.addEventListener("click", () => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(scrollY)))
        }, { once: true }))
    })
    await page.locator('#head_tabs a[href="#expertise"]').click()
    const intermediate = await page.evaluate(() => (window as any).section_motion) as number
    expect(intermediate).toBeLessThan(geometry.viewport - 2)
    await expect.poll(() => page.locator(".expertise").evaluate(node => Math.abs(node.getBoundingClientRect().top - document.querySelector("#head")!.getBoundingClientRect().bottom))).toBeLessThan(2)
    await page.locator('#head_tabs a[href="#home"]').click()
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(2)
})

test("automatic Expertise advancement never scrolls the Hero away", async ({ page }) => {
    await page.goto("/")
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(2)
    await page.waitForTimeout(7200)
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(2)
})

test("untouched preset windows are replaced and an edited split child keeps its parent", async ({ page }) => {
    test.setTimeout(90000)
    await page.goto("/desk/png-to-jpeg")
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(2)
    const navigate = (path: string) => page.evaluate(path => { const link = document.createElement("a"); link.href = path; document.body.append(link); link.click(); link.remove() }, path)
    await navigate("/privacy")
    await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", "/privacy")
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(0)
    await navigate("/desk/png-to-jpeg")
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(2)
    const child = page.locator(".desk > .desk_wbox").last(), ids = await page.locator(".desk > .desk_wbox").evaluateAll(items => items.map(item => item.id))
    // Supplying a source changes this child while preserving its split dependency.
    await child.locator('input[type="file"]').first().setInputFiles({ name: "child.txt", mimeType: "text/plain", buffer: Buffer.from("Child draft") })
    await navigate("/privacy")
    await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", "/privacy")
    for (const id of ids) await expect(page.locator(`#${id}`)).toBeHidden()
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(2)
})
