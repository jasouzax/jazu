import { test, expect } from './desk_fixture.ts'

test('GUI login retries native discovery and keeps the Host Computer at the root', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent + ' Electron/41.0.0' })
        const state = (window as any).nativeHost = { allowed: false, calls: 0, release: null as null | (() => void) }
        localStorage.setItem('jazu:network', JSON.stringify({ routers: [{ id: 'router-1', name: 'Router 1', internet: true, gateway: '192.168.1.1', mask: '255.255.255.0' }], clients: { 'host-computer': { router: 'router-1', ip: '192.168.1.3' } } }))
        window.addEventListener('message', event => {
            if (event.source !== window || event.data?.channel !== 'jazu-host' || event.data.direction !== 'to_host' || event.data.message?.type !== 'desktop') return
            const { id, request } = event.data.message
            const reply = (result: unknown, error?: object) => window.postMessage({ channel: 'jazu-host', direction: 'to_page', message: { type: 'desktop_result', id, result, error } }, location.origin)
            if (request.op === 'info') {
                state.calls++
                if (state.calls === 1) { state.release = () => reply(undefined, { code: 'EACCES', message: 'Host login required' }); return }
                if (!state.allowed) { reply(undefined, { code: 'EACCES', message: 'Host login required' }); return }
                reply({ platform: 'win32', root: '/', home: '/C:/Users/tester', layout: 'computer', hostname: 'workstation', shell: 'cmd', user: 'tester', audio: false, input: false, views: false, agent: false, drives: [{ name: 'C:', path: 'C:\\' }, { name: 'D:', path: 'D:\\' }] }); return
            }
            if (request.op === 'fs') { reply(request.request.op === 'list' ? { op: 'list', entries: [] } : { op: 'stat', stat: { kind: 'dir', size: 0, mtime: 0, mode: 0o755, writable: true } }); return }
            reply(request.op === 'drives' ? [{ name: 'C:', path: 'C:\\' }, { name: 'D:', path: 'D:\\' }] : request.op === 'windows' ? [] : {})
        })
    })
    await page.route('**/api/_/session*', route => route.fulfill({ json: { user: null, csrf: '', host_login: true, google_enabled: false } }))
    await page.goto('/desk/')
    await expect.poll(() => page.evaluate(() => (window as any).nativeHost.release !== null)).toBe(true)
    // A sign-in completes while the pre-login lookup is still in flight.
    await page.evaluate(() => { const state = (window as any).nativeHost; state.allowed = true; document.dispatchEvent(new Event('jazu:auth')); state.release() })
    await expect.poll(() => page.evaluate(() => (window as any).jazu_computes_snapshot?.list.some((item: any) => item.id === 'host-computer'))).toBe(true)
    if (await page.locator('#head_menu').getAttribute('open') === null) await page.locator('#head_menu > summary').click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    const host = page.locator('.desk_computes_menu [data-compute-id="host-computer"]')
    await expect(host).toHaveCount(1)
    await expect(host.locator('[data-compute-id="host-computer:c"]')).toHaveCount(1)
    await expect(host.locator('[data-compute-id="host-computer:d"]')).toHaveCount(1)
    await expect.poll(() => host.evaluate(node => node.parentElement?.parentElement?.matches('.desk_computes_menu')).catch(() => false)).toBe(true)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jazu:network')!).clients['host-computer'])).toBeUndefined()
    await page.evaluate(() => { (window as any).nativeHost.allowed = false; document.dispatchEvent(new Event('jazu:auth')) })
    await expect(host).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => (window as any).nativeHost.calls)).toBeGreaterThanOrEqual(3)
    expect(await page.evaluate(() => (window as any).jazu_computes_snapshot.list.some((item: any) => item.id.startsWith('host-computer')))).toBe(false)
    await page.evaluate(() => { (window as any).nativeHost.allowed = true; document.dispatchEvent(new Event('jazu:auth')) })
    await expect(host).toHaveCount(1)
    await expect.poll(() => host.evaluate(node => node.parentElement?.parentElement?.matches('.desk_computes_menu')).catch(() => false)).toBe(true)
})
