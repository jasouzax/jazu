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

for (const size of [{ width: 320, height: 844 }, { width: 390, height: 844 }]) test(`Default narrow header trades breadcrumbs for menus at ${size.width}px`, async ({ page }) => {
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
    await page.setViewportSize({ width: 200, height: 844 })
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

for (const size of [{ width: 740, height: 1000 }, { width: 960, height: 420 }]) test(`Default keeps a contiguous full tray when its contents fit at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size)
    await page.goto("/desk")
    await expect(page.locator("#head")).not.toHaveAttribute("data-header-compact", "")
    for (const id of ["head_account", "head_language", "head_theme"]) await expect(page.locator(`#${id}`)).toBeVisible()
    await page.locator("#head_menu > summary").click()
    await expect(page.locator("#head_path")).toBeVisible()
    const window = (await page.locator("#head_window").boundingBox())!, account = (await page.locator("#head_account").boundingBox())!
    expect(account.x - (window.x + window.width)).toBeLessThan(4)
    await page.screenshot({ path: `.cache/header-fit-${size.width}.png` })
    await page.setViewportSize({ width: 200, height: 600 })
    await expect(page.locator("#head")).toHaveAttribute("data-header-compact", "")
    await page.setViewportSize(size)
    await expect(page.locator("#head")).not.toHaveAttribute("data-header-compact", "")
    await expect(page.locator("#head_theme")).toBeVisible()
})

test("Default cramped tray scrolls while its menu button stays reachable and dropdowns fit the screen", async ({ page }) => {
    await page.setViewportSize({ width: 200, height: 600 })
    await page.goto("/desk")
    const head = page.locator("#head"), menu = page.locator("#head_menu > summary")
    await expect(head).toHaveAttribute("data-header-compact", "")
    await page.locator("#head_window > summary").click()
    await page.locator("#head_window > .list_drop").evaluate(async node => { await Promise.allSettled(node.getAnimations({ subtree: true }).map(animation => animation.finished)) })
    const viewport = await head.evaluate(node => node.clientWidth)
    const drop = (await page.locator("#head_window > .list_drop").boundingBox())!
    expect(drop.x).toBeGreaterThan(0); expect(drop.x + drop.width).toBeLessThan(viewport)
    expect(drop.width).toBeGreaterThan(viewport * .8)
    expect(Math.abs(drop.x - (viewport - drop.x - drop.width))).toBeLessThan(2)
    await menu.click()
    const tray = page.locator("#head_tray")
    expect(await tray.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true)
    await expect(tray).toHaveCSS("scrollbar-width", "none")
    await tray.evaluate(node => { node.scrollLeft = node.scrollWidth })
    expect(await tray.evaluate(node => node.scrollLeft)).toBeGreaterThan(0)
    const button = (await menu.boundingBox())!
    expect(button.x + button.width).toBeLessThanOrEqual(viewport)
    await menu.click()
    await expect(page.locator("#head_menu")).not.toHaveAttribute("open", "")
    await expect(page.locator("#head_path")).toHaveCSS("display", "flex")
    await page.screenshot({ path: ".cache/header-fit-200.png" })
})

test("Default very thin windows scroll history, actions and tools independently", async ({ page }) => {
    await page.goto("/desk")
    const window = page.locator(".desk_wbox").first()
    await window.evaluate(node => { node.style.width = "240px"; node.style.maxWidth = "240px" })
    for (const name of ["navigation", "actions", "tools"]) {
        const group = window.locator(`.desk_wbox_head_${name}`)
        await expect(group).toHaveCSS("scrollbar-width", "none")
        const geometry = await group.evaluate(node => ({ width: node.clientWidth, content: node.scrollWidth, square: parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5 }))
        expect(geometry.width).toBeLessThanOrEqual(geometry.square + 2)
        expect(geometry.content).toBeGreaterThan(geometry.width)
        await group.evaluate(node => { node.scrollLeft = node.scrollWidth })
        expect(await group.evaluate(node => node.scrollLeft)).toBeGreaterThan(0)
    }
    const head = (await window.locator(".desk_wbox_head").boundingBox())!, tools = (await window.locator(".desk_wbox_head_tools").boundingBox())!
    expect(tools.x + tools.width).toBeLessThanOrEqual(head.x + head.width)
    await page.screenshot({ path: ".cache/header-thin-window.png" })
})
