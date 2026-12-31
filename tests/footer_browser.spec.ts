import { test, expect, keyboard_desktop_bridge, type Page } from './desk_fixture.ts'

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }) })

async function public_host(page: Page) {
    await page.route('https://jasouza.test/**', async route => {
        const url = new URL(route.request().url())
        const response = await page.request.get(`${url.pathname}${url.search}`)
        await route.fulfill({ response })
    })
}
async function owner(page: Page) {
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: { email: 'owner@example.com', name: 'Owner', role: 'owner' }, csrf: 'test', google_enabled: false } }))
    await page.route('**/api/_/server', route => route.fulfill({ json: { online: false, owner: false, snapshot: null } }))
    await page.routeWebSocket('**/api/_/realtime', socket => { socket.send(JSON.stringify({ type: 'ready' })); socket.onMessage(message => { if (message === 'ping') socket.send('pong') }) })
}

test('host account actions have one separator when provider actions are hidden', async ({ page }) => {
    await owner(page)
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: { email: 'owner@localhost', name: 'Owner', role: 'owner' }, csrf: 'test', host_login: true, google_enabled: false } }))
    await page.goto('/privacy/')
    await page.locator('#head_account > summary').click()
    await expect(page.locator('#head_account [data-sign="out"]')).toBeVisible()
    await expect(page.locator('#head_account .list_drop_separator:visible')).toHaveCount(1)
})

for (const width of [1440, 390]) test(`footer page editing, history, preview, badges and cancel at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: 'reduce' })
    await public_host(page); await owner(page)
    let edits = 0, previews = 0, pending = 0
    await page.route('**/api/_/editor*', async route => {
        const input = route.request().postDataJSON()
        let data: any = { pending, revision: 'drafts', projects: [], owner: true }
        if (input.action === 'read') data = { editable: true, revision: 'r1', name: 'Privacy', info: 'Before', blocks: [{ tag: 'hero', attrs: { name: 'Before title' }, text: '', children: [] }] }
        if (input.action === 'preview') {
            if (input.blocks) previews++
            data = input.blocks ? { payload: { main: ['section', {}, ['section', { class: 'desk_site_map' }, ['h1', {}, input.blocks[0].attrs.name]]] } } : { payload: await (await page.request.get('/privacy/index.json')).json() }
        }
        if (input.action === 'edit') { edits++; pending = 2; data = { draft: true, pending, revision: 'saved', projects: [], owner: true } }
        await route.fulfill({ headers: { 'x-jazu-editor-node': 'home' }, json: { data } })
    })
    await page.goto('https://jasouza.test/privacy/')
    const footer = page.locator('.site_foot'), editor = footer.locator('.site_foot_editor'), publish = footer.getByRole('button', { name: 'Publish', exact: true })
    await expect(publish).toBeVisible(); await expect(publish).toBeDisabled()
    const height = await footer.evaluate(node => node.getBoundingClientRect().height)
    await editor.getByRole('button', { name: 'Edit', exact: true }).click()
    expect(await footer.evaluate(node => node.getBoundingClientRect().height)).toBe(height)
    await expect(footer).toHaveCSS('display', 'grid')
    const groups = footer.locator('.site_foot_group:visible')
    const group_bounds = await groups.evaluateAll(nodes => nodes.map(node => { const rect = node.getBoundingClientRect(); return { y: rect.y, height: rect.height } }))
    expect(new Set(group_bounds.map(rect => rect.height)).size).toBe(1)
    for (const rect of group_bounds) {
        const bounds = (await footer.boundingBox())!
        expect(rect.y).toBeGreaterThanOrEqual(bounds.y)
        expect(rect.y + rect.height).toBeLessThanOrEqual(bounds.y + bounds.height)
    }
    const preview = editor.getByRole('button', { name: 'Preview', exact: true })
    await expect(preview).toHaveCSS('border-top-left-radius', '0px')
    await expect(preview).toHaveCSS('border-top-right-radius', '0px')

    await expect(page.locator('.site_foot_source')).toHaveText('node home')
    const save = editor.getByRole('button', { name: 'Save', exact: true }), undo = editor.getByRole('button', { name: 'Undo', exact: true }), redo = editor.getByRole('button', { name: 'Redo', exact: true })
    await expect(save).toBeDisabled(); await expect(undo).toBeDisabled(); await expect(redo).toBeDisabled()
    const title = page.locator('.desk_site_editor').getByLabel('Title', { exact: true })
    await title.fill('Unsaved title')
    await undo.focus()
    await page.keyboard.press('Tab'); await expect(editor.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
    await page.keyboard.press('ArrowRight'); await expect(editor.getByRole('button', { name: 'Preview', exact: true })).toBeFocused()
    await expect(save.locator('.site_foot_badge')).toHaveText('1'); await expect(save).toBeEnabled()
    await undo.click(); await expect(title).toHaveValue('Before title'); await expect(save).toBeDisabled()
    await redo.click(); await expect(title).toHaveValue('Unsaved title')
    expect(await footer.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    const controls = footer.locator('.site_foot_controls')
    await controls.evaluate(node => { node.scrollLeft = 0 })
    expect((await undo.boundingBox())!.x).toBeGreaterThanOrEqual((await controls.boundingBox())!.x - 1)
    await page.screenshot({ path: `.cache/footer-editing-${width}.png` })
    await editor.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(page.locator('.desk_site_preview h1')).toHaveText('Unsaved title')
    expect(previews).toBe(1); expect(edits).toBe(0)
    await editor.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(title).toBeVisible()
    await editor.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(editor.getByRole('button', { name: 'Edit', exact: true })).toBeVisible(); expect(edits).toBe(0)
    await expect(page.locator('.site_foot_source')).toHaveText('jasouza.test')
    await editor.getByRole('button', { name: 'Edit', exact: true }).click()
    await title.fill('Saved title')
    if (width === 390) await title.press('Enter'); else await save.click()
    await expect(editor.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    await expect(publish.locator('.site_foot_badge')).toHaveText('2'); await expect(publish).toBeEnabled()
    await expect(footer).not.toContainText(/All changes saved|Unsaved changes|private draft files/)
    expect(await footer.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: `.cache/footer-${width}.png` })
    await page.context().setOffline(true)
    await expect(page.locator('.site_foot_environment')).toHaveAttribute('data-state', 'offline')
    await page.context().setOffline(false)
    await expect(page.locator('.site_foot_environment')).toHaveAttribute('data-state', 'ready')
})

test('public footer stays gray without opening a guest realtime connection', async ({ page }) => {
    await public_host(page)
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: null, csrf: '', google_enabled: false } }))
    let sockets = 0; page.on('websocket', () => sockets++)
    await page.goto('https://jasouza.test/privacy/')
    await expect(page.locator('.site_foot_environment')).toHaveAttribute('data-state', 'idle')
    await expect(page.locator('.site_foot_source')).toHaveText('jasouza.test')
    await expect(page.locator('.site_foot_controls button:visible')).toHaveCount(0)
    expect(sockets).toBe(0)
    const nav = await page.locator('.site_foot_navigation').boundingBox()
    const footer = await page.locator('.site_foot').boundingBox()
    expect(nav!.x + nav!.width / 2).toBeCloseTo(footer!.x + footer!.width / 2, 0)
})

for (const session of [false, true]) test(`native footer identifies ${session ? 'desktop' : 'app'}`, async ({ page }) => {
    await keyboard_desktop_bridge(page, session)
    await page.goto('/privacy/')
    await expect(page.locator('.site_foot_source')).toHaveText(session ? 'desktop' : 'app')
})


test('connection status distinguishes connecting, ready and disconnected transports', async ({ page }) => {
    await owner(page)
    let socket: import('@playwright/test').WebSocketRoute | undefined
    await page.routeWebSocket('**/api/_/realtime', value => { socket = value })
    await page.goto('/privacy/')
    await expect(page.locator('.site_foot_environment')).toHaveAttribute('data-state', 'connecting')
    await expect.poll(() => !!socket).toBe(true)
    socket!.send(JSON.stringify({ type: 'ready' }))
    await expect(page.locator('.site_foot_environment')).toHaveAttribute('data-state', 'ready')
    socket!.close({ code: 1000 })
    await expect(page.locator('.site_foot_environment')).toHaveAttribute('data-state', 'offline')
})

test('Discard clears current edits and all drafts while publication controls remain visible', async ({ page }) => {
    await owner(page); await page.emulateMedia({ reducedMotion: 'reduce' })
    let pending = 2, discarded = 0, published = 0
    await page.route('**/api/_/editor*', async route => {
        const input = route.request().postDataJSON()
        let data: any = { pending, revision: 'drafts', projects: [], owner: true }
        if (input.action === 'read') data = { editable: true, revision: 'r1', name: 'Privacy', info: 'Before', blocks: [] }
        if (input.action === 'preview') data = { payload: await (await page.request.get('/privacy/index.json')).json() }
        if (input.action === 'discard' || input.action === 'publish') {
            if (input.action === 'discard') discarded++; else published++
            pending = 0; data = { draft: true, pending, revision: 'empty', projects: [], owner: true }
        }
        await route.fulfill({ json: { data } })
    })
    await page.goto('/privacy/')
    const footer = page.locator('.site_foot'), publish = footer.getByRole('button', { name: 'Publish', exact: true })
    await expect(publish.locator('.site_foot_badge')).toHaveText('2')
    await footer.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.locator('.desk_site_editor').getByLabel('Page name', { exact: true }).fill('Unsaved name')
    await footer.getByRole('button', { name: 'Discard', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click()
    await expect(publish).toBeVisible(); await expect(publish).toBeDisabled()
    await expect(page.locator('.desk_site_editor')).toHaveCount(0)
    expect(discarded).toBe(1)
    pending = 2; await page.evaluate(() => document.dispatchEvent(new Event('jazu:auth')))
    await expect(publish).toBeEnabled(); await publish.click()
    await expect(publish).toBeDisabled(); expect(published).toBe(1)
    await expect(footer.getByRole('button', { name: 'Discard', exact: true })).toBeVisible()
})

test('project settings reuse footer history, preview and cancellation', async ({ page }) => {
    let edits = 0
    await owner(page); await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.route('**/api/_/editor*', async route => {
        const input = route.request().postDataJSON()
        if (input.action === 'edit') edits++
        const data = input.action === 'settings' ? { project: 'jazu', revision: 'r1', languages: ['en'], name: 'JAZU', description: 'Before', date: '2026-01-01', visibility: 'public', collaborators: [], authors: [] }
            : input.action === 'read' ? { editable: true, revision: 'r1', name: 'JAZU', blocks: [] } : { pending: 0, revision: '', projects: [], owner: true }
        await route.fulfill({ json: { data } })
    })
    await page.goto('/projects/jazu/')
    if (!await page.locator('#head_menu').evaluate(node => (node as HTMLDetailsElement).open)) await page.locator('#head_menu > summary').click()
    await page.locator('[data-options-for="site:pages"]').getByRole('button', { name: 'Project settings', exact: true }).click()
    const form = page.locator('[data-project-settings]'), footer = page.locator('.site_foot_editor .site_page_editor')
    await expect(form).toBeVisible()
    const name = form.getByLabel('Project name', { exact: true })
    await name.fill('Changed name')
    await expect(footer.getByRole('button', { name: 'Save', exact: true }).locator('.site_foot_badge')).toHaveText('1')
    await footer.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(name).toHaveValue('JAZU')
    await footer.getByRole('button', { name: 'Redo', exact: true }).click(); await expect(name).toHaveValue('Changed name')
    await footer.getByRole('button', { name: 'Preview', exact: true }).click(); await expect(name).toBeDisabled()
    await footer.getByRole('button', { name: 'Cancel', exact: true }).click(); await expect(form).toHaveCount(0)
    await page.locator('[data-options-for="site:pages"]').getByRole('button', { name: 'Project settings', exact: true }).click()
    await name.fill('Submit with Enter'); await name.press('Enter')
    await expect(form).toHaveCount(0); expect(edits).toBe(1)
})


for (const theme of ['fresh', 'memory', 'vscodium']) test(`footer slots remain usable in ${theme} at portrait width`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 }); await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(theme => localStorage.setItem('jazu_theme', theme), theme)
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: null, csrf: '', google_enabled: false } }))
    await page.goto('/privacy/')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const footer = page.locator('.site_foot')
    await expect(footer).toBeVisible(); await expect(footer).toHaveCSS('position', 'fixed')
    await expect(footer.locator('.site_foot_environment')).toHaveAttribute('data-state', 'idle')
    expect(await footer.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    const bounds = (await footer.boundingBox())!, navigation = (await footer.locator('.site_foot_navigation').boundingBox())!
    expect(Math.abs(navigation.x + navigation.width / 2 - bounds.x - bounds.width / 2)).toBeLessThan(2)
    await page.screenshot({ path: `.cache/footer-theme-${theme}.png` })
})


test('footer exposes read failures without opening an editor', async ({ page }) => {
    await owner(page)
    await page.route('**/api/_/editor*', async route => {
        const input = route.request().postDataJSON()
        await route.fulfill({ json: { data: input.action === 'read' ? { editable: false, reason: 'Generated pages cannot be edited here' } : { pending: 0, revision: '', projects: [], owner: true } } })
    })
    await page.goto('/privacy/')
    await page.locator('.site_foot_editor').getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(page.locator('.site_foot_editor [role="status"]')).toHaveText('Generated pages cannot be edited here')
    await expect(page.locator('.desk_site_editor')).toHaveCount(0)
})


test('cached outline and project settings keep the visible node source across menu switches', async ({ page }) => {
    await public_host(page); await owner(page); await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.route('**/api/_/editor*', async route => {
        const input = route.request().postDataJSON()
        const data = input.action === 'settings' ? { project: 'jazu', revision: 'r1', languages: ['en'], name: 'JAZU', description: '', date: '2026-01-01', visibility: 'public', collaborators: [], authors: [] }
            : input.action === 'read' ? { editable: true, revision: 'r1', name: 'JAZU', blocks: [] } : { pending: 0, revision: '', projects: [], owner: true }
        await route.fulfill({ headers: { 'x-jazu-editor-node': 'home' }, json: { data } })
    })
    await page.goto('https://jasouza.test/projects/jazu/')
    const source = page.locator('.site_foot_source')
    await expect(source).toHaveText('node home')
    if (!await page.locator('#head_menu').evaluate(node => (node as HTMLDetailsElement).open)) await page.locator('#head_menu > summary').click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
    await expect(page.locator('.desk_overview_edit')).toBeEnabled()
    await page.locator('.desk_side_tabs_drop[data-path="file:///"] > summary').click()
    await expect(source).toHaveText('jasouza.test')
    await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
    await expect(source).toHaveText('node home')
    await page.locator('.desk_side_tabs_drop[data-path="site:pages"] > summary').click()
    await page.locator('[data-options-for="site:pages"]').getByRole('button', { name: 'Project settings', exact: true }).click()
    await expect(page.locator('[data-project-settings]')).toBeVisible()
    await expect(source).toHaveText('node home')
    await page.locator('.site_foot_editor .site_page_editor').getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(source).toHaveText('node home')
})


for (const session of [false, true]) test(`native guest ${session ? 'desktop' : 'app'} identity survives auth changes and IPC loss`, async ({ page }) => {
    await page.clock.install()
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: null, csrf: '', google_enabled: false, host_login: true } }))
    await page.addInitScript(session => {
        Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent + ' Electron/45.8.2' })
        ;(window as any).nativeResponsive = true
        window.addEventListener('message', event => {
            if (event.source !== window || event.data?.channel !== 'jazu-host' || event.data.direction !== 'to_host' || event.data.message?.type !== 'desktop') return
            const { id, request } = event.data.message
            if (request.op === 'environment' && !(window as any).nativeResponsive) return
            window.postMessage({ channel: 'jazu-host', direction: 'to_page', message: { type: 'desktop_result', id, ...(request.op === 'environment' ? { result: { session } } : { error: { code: 'EACCES', message: 'Host login required' } }) } }, location.origin)
        })
    }, session)
    let sockets = 0; page.on('websocket', () => sockets++)
    await page.goto('/privacy/')
    const source = page.locator('.site_foot_source'), state = page.locator('.site_foot_environment')
    await expect(source).toHaveText(session ? 'desktop' : 'app'); await expect(state).toHaveAttribute('data-state', 'ready')
    await expect(page.locator('[data-native-desktop]')).toHaveCount(0)
    await page.evaluate(() => document.dispatchEvent(new Event('jazu:auth')))
    await expect(source).toHaveText(session ? 'desktop' : 'app'); await expect(state).toHaveAttribute('data-state', 'ready')
    await page.evaluate(() => { (window as any).nativeResponsive = false })
    await page.clock.fastForward(30000); await page.clock.fastForward(15000)
    await expect(state).toHaveAttribute('data-state', 'offline'); await expect(source).toHaveText(session ? 'desktop' : 'app')
    await page.evaluate(() => { (window as any).nativeResponsive = true })
    await page.clock.fastForward(30000)
    await expect(state).toHaveAttribute('data-state', 'ready')
    expect(sockets).toBe(0)
})

test('a web guest footer follows the existing messaging connection', async ({ page }) => {
    await public_host(page)
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: null, csrf: '', google_enabled: false } }))
    await page.route('**/api/_/work/session', route => route.fulfill({ json: { csrf: '', owner_email: 'owner@example.com', owner_key: null, room: null, guest_room: null } }))
    let socket: import('@playwright/test').WebSocketRoute | undefined
    await page.routeWebSocket('**/api/_/realtime', value => { socket = value })
    await page.goto('https://jasouza.test/privacy/')
    const state = page.locator('.site_foot_environment')
    await expect(state).toHaveAttribute('data-state', 'idle'); expect(socket).toBeUndefined()
    if (!await page.locator('#head_menu').evaluate(node => (node as HTMLDetailsElement).open)) await page.locator('#head_menu > summary').click()
    await page.locator('.desk_side_tabs_drop[data-path^="im:"] > summary').click()
    await page.getByRole('button', { name: 'Message owner', exact: true }).click()
    await expect.poll(() => !!socket).toBe(true)
    await expect(state).toHaveAttribute('data-state', 'connecting')
    socket!.send(JSON.stringify({ type: 'ready' }))
    await expect(state).toHaveAttribute('data-state', 'ready')
    socket!.close({ code: 1000 })
    await expect(state).toHaveAttribute('data-state', 'offline')
    await expect(page.locator('.site_foot_source')).toHaveText('jasouza.test')
})


test('an HTTP guest with an Electron user agent has no native identity or connection', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent + ' Electron/45.8.2' }))
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: null, csrf: '', google_enabled: false } }))
    await page.goto('/privacy/')
    await expect(page.locator('.site_foot_source')).toHaveText(new URL(page.url()).host)
    await expect(page.locator('.site_foot_environment')).toHaveAttribute('data-state', 'idle')
})
