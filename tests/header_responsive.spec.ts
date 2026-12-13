import { test, expect } from "./desk_fixture.ts"

for (const theme of ["default", "memory", "fresh"]) test(`${theme} landscape caption controls are painted while their dropdown is closed`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem("jazu_theme", theme), theme)
    await page.goto("/desk")
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
    await expect(page.locator("#head_window")).not.toHaveAttribute("open", "")
    for (const id of ["head_new", "head_mini", "head_full", "head_exit"]) await expect(page.locator(`#${id}`)).toBeVisible()
    const paint = await page.locator("#head_window").evaluate(node => {
        const style = getComputedStyle(node, "::details-content")
        return { opacity: style.opacity, visibility: style.contentVisibility }
    })
    expect(paint).toEqual({ opacity: "1", visibility: "visible" })
})

for (const size of [{ width: 320, height: 844 }, { width: 390, height: 844 }, { width: 500, height: 420 }, { width: 740, height: 420 }]) test(`Default narrow header trades breadcrumbs for menus at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size)
    await page.goto("/desk/png-to-jpg")
    const path = page.locator("#head_path"), menu = page.locator("#head_menu > summary")
    await expect(path).toBeVisible()
    for (const id of ["head_account", "head_language", "head_theme"]) await expect(page.locator(`#${id}`)).toBeHidden()
    await expect(page.locator("#head_window > summary")).toBeVisible()
    await expect(page.locator("#head_signature")).toBeVisible()
    await expect(path).toHaveCSS("scrollbar-width", "none")
    await path.evaluate(node => { for (const link of node.querySelectorAll("a")) link.textContent += " a long breadcrumb name"; node.scrollLeft = 100 })
    expect(await path.evaluate(node => node.scrollLeft)).toBeGreaterThan(0)
    await menu.click()
    await expect(path).toBeHidden()
    for (const id of ["head_account", "head_language", "head_theme"]) await expect(page.locator(`#${id}`)).toBeVisible()
    await expect(page.locator("#head_signature")).toBeVisible()
    await expect(page.locator("#head_window > summary")).toBeVisible()
    for (const selector of ["#head_signature", "#head_window > summary", "#head_account > summary", "#head_language > summary", "#head_theme > summary", "#head_menu > summary"]) {
        const box = (await page.locator(selector).boundingBox())!
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(size.width)
    }
    await menu.click()
    await expect(path).toBeVisible()
    await expect(page.locator("#head_theme")).toBeHidden()
    await page.screenshot({ path: `.cache/header-default-${size.width}.png` })
})

test("Memory portrait keeps New and Close beside a scrolling breadcrumb", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("jazu_theme", "memory"))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/desk/png-to-jpg")
    await expect(page.locator("#head_new")).toBeVisible()
    await expect(page.locator("#head_exit")).toBeVisible()
    for (const id of ["head_mini", "head_full", "head_window > summary"]) await expect(page.locator(`#${id}`)).toBeHidden()
    await expect(page.locator("#head_path")).toHaveCSS("scrollbar-width", "none")
    await page.locator("#head_path").evaluate(node => { for (const link of node.querySelectorAll("a")) link.textContent += " a long breadcrumb name"; node.scrollLeft = 100 })
    expect(await page.locator("#head_path").evaluate(node => node.scrollLeft)).toBeGreaterThan(0)
    const path = (await page.locator("#head_path").boundingBox())!, buttons = (await page.locator("#head_window").boundingBox())!
    expect(path.x + path.width).toBeLessThanOrEqual(buttons.x)
    await expect(page.locator("#head_theme")).toBeVisible()
    await page.screenshot({ path: ".cache/header-memory-portrait.png" })
})

test("Default narrow pages without a desktop sidebar still expose their tray menus", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/")
    const menu = page.locator("#head_menu > summary")
    await expect(menu).toBeVisible()
    await expect(page.locator("#head_theme")).toBeHidden()
    await menu.click()
    for (const id of ["head_account", "head_language", "head_theme"]) await expect(page.locator(`#${id}`)).toBeVisible()
    await expect(page.locator("#head_path")).toBeHidden()
    await page.locator("#head_theme > summary").click()
    await expect(page.locator('label[for="theme_name_memory"]')).toBeVisible()
})

test("theme selection closes the dropdown including the already selected theme", async ({ page }) => {
    await page.goto("/desk")
    const menu = page.locator("#head_theme")
    for (const theme of ["default", "memory", "fresh", "default"]) {
        await menu.locator(":scope > summary").click()
        await page.locator(`label[for="theme_name_${theme}"]`).click()
        await expect(menu).not.toHaveAttribute("open", "")
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
    }
})
