import { test, expect } from "./desk_fixture.ts"
import { show_certificate } from "../src/gui/certificate.ts"

test("certificate information stays in account chrome and survives SPA navigation without adding document height", async ({ page }) => {
    await page.goto("/desk")
    const before = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.evaluate(show_certificate, "AA:".repeat(31) + "AA")
    await expect(page.locator("#head_account #jazu-lan-certificate")).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(before)
    await page.evaluate(() => { const a = document.createElement("a"); a.href = "/privacy"; document.body.append(a); a.click(); a.remove() })
    await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", "/privacy")
    await expect(page.locator("#head_account #jazu-lan-certificate")).toHaveCount(1)
})

for (const width of [1440, 390]) test(`empty outline exposes sticky Edit, sections and People icon at ${width}px`, async ({ page }) => {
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
    await expect(page.locator('[data-path="desk:people"] > summary svg')).toHaveCount(1)
    await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
    if (width < 600 && await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
    const outline = page.locator(".desk_overview"), edit = outline.locator(".desk_overview_edit")
    await expect(edit).toBeEnabled()
    expect(await edit.evaluate(node => node.getBoundingClientRect().top >= document.getElementById("head")!.getBoundingClientRect().bottom - 1)).toBe(true)
    await edit.click()
    await expect(outline.getByRole("button", { name: "+ Section", exact: true })).toBeVisible()
    await outline.getByRole("button", { name: "+ Section", exact: true }).click()
    await expect(outline.locator('.desk_overview_row[data-tag="point"]')).toHaveCount(1)
    await outline.getByRole("button", { name: "Save", exact: true }).click()
    await expect.poll(() => edits).toBe(1)
    expect(blocks[0].tag).toBe("point")
})
