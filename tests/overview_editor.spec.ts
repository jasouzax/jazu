import { readFileSync } from 'node:fs'
import { test, expect, type Page } from './desk_fixture.ts'
import { parse_xml } from '../shared/content/xml.ts'
import { to_block, block_xml } from '../shared/research/blocks.ts'

async function editor(page: Page) {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const project = parse_xml(readFileSync(new URL('../content/projects.xml', import.meta.url), 'utf8'), 'projects.xml').find(node => node.tag === 'project' && node.attrs.id === 'jazu')!
    let blocks = project.children.find(node => node.tag === 'research')!.children.map(to_block)
    const edits: string[] = []
    await page.addInitScript(() => { localStorage.setItem('jazu_mode', 'dark'); localStorage.setItem('jazu_theme', 'default') })
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: { email: 'jason@localhost', name: 'jason', role: 'owner' }, csrf: 'test', host_login: true, google_enabled: false } }))
    await page.route('**/api/_/editor*', async route => {
        const command = route.request().postDataJSON()
        if (command.action === 'edit') { blocks = command.blocks; edits.push(blocks.map(block_xml).join('')) }
        await route.fulfill({ json: { data: command.action === 'read' ? { editable: true, revision: 'test', name: project.attrs.name, blocks } : {} } })
    })
    await page.goto('/projects/jazu/')
    if (await page.locator('#head_menu').getAttribute('open') === null) await page.locator('#head_menu > summary').click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
    if (await page.evaluate(() => innerWidth < innerHeight) && await page.locator('#head_menu').getAttribute('open') !== null) await page.locator('#head_menu > summary').click()
    const overview = page.locator('.desk_overview')
    await overview.locator('.desk_overview_edit').click()
    await expect(overview.locator('.desk_overview_bar')).toBeVisible()
    return { overview, edits }
}

test('Overview visual editing preserves formatting through history, preview and save', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 })
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.stack || error.message))
    const { overview, edits } = await editor(page)
    await overview.locator('.desk_overview_row[data-tag="p"] > [data-block]').first().click()
    const field = overview.locator('[contenteditable="true"]')
    await expect(field).toBeVisible()
    await page.screenshot({ path: '.cache/outline-editor-desktop.png' })
    await overview.getByRole('button', { name: 'XML source', exact: true }).click()
    await expect(overview.locator('textarea')).toHaveValue(/<ref id="static_sites"/)
    await overview.locator('.desk_overview_source').click()
    await field.fill('Updated paragraph')
    await field.evaluate(node => { const range = document.createRange(); range.selectNodeContents(node); const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range) })
    await overview.getByRole('button', { name: 'Bold', exact: true }).click()
    await expect(field.locator('b')).toHaveText('Updated paragraph')
    await overview.getByRole('button', { name: 'Apply', exact: true }).click()
    await expect(overview.locator('.desk_overview_status')).toHaveText('Unsaved changes')
    await overview.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(overview.getByText('Updated paragraph', { exact: true })).toHaveCount(0)
    await overview.getByRole('button', { name: 'Redo', exact: true }).click()
    await expect(overview.getByText('Updated paragraph', { exact: true })).toBeVisible()
    await overview.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(overview.locator('.desk_overview_add')).toHaveCount(0)
    await expect(overview.getByText('Updated paragraph', { exact: true })).toBeVisible()
    await overview.getByRole('button', { name: 'Edit', exact: true }).click()
    await overview.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => edits.length).toBe(1)
    expect(edits[0]).toContain('<b>Updated paragraph</b>')
    await expect(overview.locator('.desk_overview_status')).toHaveText('Draft saved')
    expect(errors).toEqual([])
})

test('Overview edit controls fit a narrow viewport and remain keyboard accessible', async ({ page }) => {
    await page.setViewportSize({ width: 585, height: 867 })
    const { overview } = await editor(page)
    if (await page.locator('#head_menu').getAttribute('open') !== null) await page.locator('#head_menu > summary').click()
    await overview.locator('.desk_overview_row[data-tag="p"] > [data-block]').first().focus()
    await page.keyboard.press('Enter')
    await expect(overview.locator('[contenteditable="true"]')).toBeVisible()
    const bar = overview.locator('.desk_overview_bar')
    expect(await bar.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    await page.screenshot({ path: '.cache/outline-editor-mobile.png' })
    await page.keyboard.press('Escape')
    await expect(overview.locator('.desk_overview_form')).toHaveCount(0)
})

test('front matter insertion and sticky headers do not overlap while scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 })
    const { overview } = await editor(page)
    await expect(overview.locator('.desk_overview_row[data-tag="header"] > .desk_overview_add')).toHaveCount(0)
    await expect(overview.locator('.desk_overview_row[data-tag="abstract"] .desk_overview_add')).toHaveCount(0)
    await expect(overview.locator('.desk_overview_row[data-tag="keywords"] > .desk_overview_add')).toHaveCount(1)
    await overview.evaluate(node => { node.scrollTop = 650 })
    await expect.poll(async () => {
        const header = (await overview.locator('.desk_overview_row[data-tag="header"]').boundingBox())!
        const point = (await overview.locator('.desk_overview_row[data-tag="point"]').first().boundingBox())!
        return point.y - (header.y + header.height)
    }).toBeGreaterThanOrEqual(-1)
    expect(await overview.evaluate(node => getComputedStyle(node).isolation)).toBe('isolate')
    await page.screenshot({ path: '.cache/outline-sticky-headers.png' })
})

test('project outlines are static content and stay visible in Sites and after repeated tab changes', async ({ page, browser, baseURL }) => {
    const staticContext = await browser.newContext({ javaScriptEnabled: false, baseURL })
    try {
        const raw = await staticContext.newPage()
        await raw.goto('/projects/jazu/')
        await expect(raw.locator('.desk_site_map > .research_view')).toBeVisible()
        await expect(raw.locator('.desk_site_map .research_paper_head h1')).toHaveCount(1)
    } finally { await staticContext.close() }
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: { email: 'owner@localhost', role: 'owner' }, csrf: 'test', host_login: true } }))
    await page.route('**/api/_/editor*', route => route.fulfill({ status: 503, json: { error: { message: 'Offline' } } }))
    await page.goto('/')
    if (await page.locator('#head_menu').getAttribute('open') === null) await page.locator('#head_menu > summary').click()
    const project = page.locator('.desk_side_page[data-path="site:pages"] a[href$="/projects/jazu"], .desk_side_page[data-path="site:pages"] a[href*="/projects/jazu/"]').first()
    await project.evaluate(node => { let parent = node.parentElement; while (parent) { if (parent instanceof HTMLDetailsElement) parent.open = true; parent = parent.parentElement } })
    await project.click()
    const outline = page.locator('.desk_overview')
    await expect(outline.locator('.research_view')).toBeVisible()
    await expect(page.locator('.desk_side_tabs_drop[data-path="site:pages"]')).toHaveAttribute('open', '')
    for (let i = 0; i < 3; i++) {
        await page.locator('.desk_side_tabs_drop[data-path="file:///"] > summary').click()
        await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
        await expect(outline.locator('.research_view')).toBeVisible()
        await expect(page.locator('.desk_side_page[data-path="desk:overview"] .desk_side_item').first()).toBeVisible()
    }
})

test('Edit stays disabled during discovery, activates explicitly, and fades when unavailable', async ({ page }) => {
    let release!: () => void
    const ready = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: { email: 'owner@localhost', role: 'owner' }, csrf: 'test', host_login: true } }))
    await page.route('**/api/_/editor*', async route => {
        await ready
        await route.fulfill({ json: { data: { editable: true, revision: 'test', blocks: [{ tag: 'point', attrs: { name: 'Editable section' }, text: '', children: [] }] } } })
    })
    await page.goto('/projects/jazu/')
    const outline = page.locator('.desk_overview'), edit = outline.locator('.desk_overview_edit')
    await expect(edit).toBeVisible()
    await expect(edit).toBeDisabled()
    expect(Number(await edit.evaluate(node => getComputedStyle(node).opacity))).toBeLessThan(1)
    await expect(outline.locator('.research_view')).toBeVisible()
    await page.screenshot({ path: '.cache/project-outline-read.png' })
    release()
    await expect(edit).toBeEnabled()
    await expect(outline.locator('.desk_overview_bar')).toHaveCount(0)
    await edit.click()
    await expect(outline.locator('.desk_overview_bar')).toBeVisible()
    await page.evaluate(async () => { document.dispatchEvent(new Event('jazu:auth')); await new Promise(requestAnimationFrame) })
    await expect(outline.locator('.desk_overview_bar')).toBeVisible()
    await outline.locator('.desk_overview_discard').click()
    await expect(outline.locator('.desk_overview_bar')).toHaveCount(0)
    await page.unroute('**/api/_/editor*')
    await page.route('**/api/_/editor*', route => route.fulfill({ status: 503, json: { error: { message: 'Offline' } } }))
    await page.reload()
    await expect(edit).toHaveAttribute('data-state', 'unavailable')
    await expect(edit).toHaveCSS('opacity', '0')
    await expect(outline.locator('.research_view')).toBeVisible()
})
