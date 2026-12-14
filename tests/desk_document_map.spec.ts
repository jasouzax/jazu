import { test, expect } from "./desk_fixture.ts"

for (const width of [1440, 390]) test(`site maps use document scrolling without clipped headings or footer gaps at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message))
    await page.goto("/")
    await expect(page.locator(".desk")).toHaveAttribute("data-display-mode", "map")
    await page.waitForFunction(() => !!document.documentElement.style.getPropertyValue("--site-header-inset"))
    expect(await page.locator(".desk_site_map").evaluate(map => ({
        overflow: getComputedStyle(map).overflowY,
        deskOverflow: getComputedStyle(map.parentElement!).overflowY,
        innerScroll: map.scrollHeight > map.clientHeight + 1,
        documentScroll: document.scrollingElement!.scrollHeight > innerHeight,
    }))).toEqual({ overflow: "visible", deskOverflow: "visible", innerScroll: false, documentScroll: true })
    await page.locator('#head_tabs a[href="#expertise"]').click()
    await expect.poll(() => page.locator(".expertise").evaluate(section => Math.abs(section.getBoundingClientRect().top - document.querySelector("#head")!.getBoundingClientRect().bottom))).toBeLessThan(2)
    const section = await page.locator(".expertise").evaluate(section => ({
        top: section.getBoundingClientRect().top, bottom: section.getBoundingClientRect().bottom,
        heading: section.querySelector(".expertise_head")!.getBoundingClientRect().top,
        contact: document.querySelector("#contact")!.getBoundingClientRect().top,
    }))
    expect(section.heading).toBeGreaterThanOrEqual(section.top - 1)
    if (width === 1440) expect(await page.locator(".expertise_head .tabgroup_name").evaluateAll(labels => Math.min(...labels.map(label => label.getBoundingClientRect().top)))).toBeGreaterThanOrEqual(section.top - 1)
    expect(Math.abs(section.contact - section.bottom)).toBeLessThan(2)
    if (width === 1440) expect(Math.abs(section.bottom - await page.locator(".site_foot").evaluate(footer => footer.getBoundingClientRect().top))).toBeLessThan(2)
    await page.screenshot({ path: `.cache/document-map-${width}.png` })
    const position = await page.evaluate(() => scrollY)
    expect(position).toBeGreaterThan(100)
    await expect(page.locator(".desk_site_map")).toHaveJSProperty("scrollTop", 0)
    await page.keyboard.press("Control+Enter")
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(1)
    await expect(page.locator(".desk_site_map")).toBeHidden()
    await page.locator('#head_tabs a[data-desk-tab]').last().click()
    await expect(page.locator(".desk_site_map")).toBeVisible()
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(position, 0)
    if (width === 390) {
        const documentHeight = await page.evaluate(() => document.documentElement.scrollHeight)
        await page.locator("#head_menu > summary").click()
        await expect(page.locator(".desk_site_map")).toBeVisible()
        await expect(page.locator(".expertise")).toBeVisible()
        await expect(page.locator(".desk_site_map")).toHaveJSProperty("inert", true)
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(documentHeight)
        await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(position, 0)
        await page.locator("#head_menu > summary").click()
        await expect(page.locator(".desk_site_map")).toBeVisible()
        await expect(page.locator(".desk_site_map")).toHaveJSProperty("inert", false)
        await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(position, 0)
    }
    await page.locator('#head_tabs a[href="#contact"]').click()
    await expect.poll(() => page.locator(".site_foot").evaluate(footer => Math.abs(footer.getBoundingClientRect().bottom - (innerHeight - parseFloat(getComputedStyle(document.body).marginBottom))))).toBeLessThan(2)
    expect(errors).toEqual([])
})
