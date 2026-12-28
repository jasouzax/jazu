import { test, expect } from "./desk_fixture.ts"

test("certificate information is absent from site chrome", async ({ page }) => {
    await page.goto("/desk")
    await expect(page.locator("#jazu-lan-certificate")).toHaveCount(0)
    await page.evaluate(() => { const a = document.createElement("a"); a.href = "/privacy"; document.body.append(a); a.click(); a.remove() })
    await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", "/privacy")
    await expect(page.locator("#jazu-lan-certificate")).toHaveCount(0)
})

test("Sites Edit stays in the footer before selecting Overview", async ({ page }) => {
    await page.route("**/api/_/session*", route => route.fulfill({ json: { user: { email: "owner@example.invalid", name: "Owner", role: "owner" }, csrf: "test", google_enabled: false } }))
    await page.goto("/privacy/")
    const edit = page.locator(".site_foot_editor .site_page_edit")
    await expect(edit).toBeVisible()
    expect(await edit.evaluate(node => getComputedStyle(node.closest(".site_foot")!).position)).toBe("fixed")
    expect(await edit.evaluate(node => { const rect = node.getBoundingClientRect(); return rect.top >= document.getElementById("head")!.getBoundingClientRect().bottom && node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) })).toBe(true)
    expect(await edit.evaluate(node => { const height = document.documentElement.scrollHeight; node.parentElement!.style.display = "none"; return document.documentElement.scrollHeight === height })).toBe(true)
})

for (const width of [1440, 390]) test(`empty outline exposes footer Edit, sections and People icon at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: "reduce" })
    await page.route("**/api/_/session*", route => route.fulfill({ json: { user: { email: "owner@example.invalid", name: "Owner", role: "owner" }, csrf: "test", google_enabled: false } }))
    let blocks: any[] = [], edits = 0
    await page.route("**/api/_/editor*", async route => {
        const command = route.request().postDataJSON()
        if (command.action === "edit") { blocks = command.blocks; edits++ }
        await route.fulfill({ json: { data: command.action === "read" ? { editable: true, revision: "empty", name: "Empty project", blocks } : {} } })
    })
    await page.goto("/projects/jazu/")
    if (!await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
    await expect(page.locator('[data-path="desk:people"] > summary .desk_menu_tab_icon')).not.toHaveText('')
    await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
    if (width < 600 && await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
    const outline = page.locator(".desk_overview"), edit = page.locator(".site_foot .desk_overview_edit")
    await expect(edit).toBeEnabled()
    expect(await edit.evaluate(node => getComputedStyle(node.closest('.site_foot')!).position)).toBe("fixed")
    expect(await edit.evaluate(node => node.getBoundingClientRect().top >= document.getElementById("head")!.getBoundingClientRect().bottom - 1)).toBe(true)
    await edit.click()
    await expect(outline.getByRole("button", { name: "+ Section", exact: true })).toBeVisible()
    await outline.getByRole("button", { name: "+ Section", exact: true }).click()
    await expect(outline.locator('.desk_overview_row[data-tag="point"]')).toHaveCount(1)
    await page.locator('.site_foot').getByRole("button", { name: "Save", exact: true }).click()
    await expect.poll(() => edits).toBe(1)
    expect(blocks[0].tag).toBe("point")
})
