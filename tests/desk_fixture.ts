// Desk input APIs can target inert controls. Wait for the real loading lifecycle before issuing navigation-dependent edits.
import { test as base, expect as base_expect, type Page } from "@playwright/test"
export { type Page, type Locator } from "@playwright/test"

export const expect = base_expect.configure({ timeout: 15000 })

/** Keyboard tests supply only the native capabilities needed for app/session modifier routing. */
export async function keyboard_desktop_bridge(page: Page, session: boolean): Promise<void> {
    await page.addInitScript(session => {
        Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent + ' Electron/45.8.2' })
        window.addEventListener('message', event => {
            if (event.source !== window || event.data?.channel !== 'jazu-host' || event.data.direction !== 'to_host' || event.data.message?.type !== 'desktop') return
            const { id, request } = event.data.message
            const result = request.op === 'environment' ? { session } : request.op === 'info' ? { platform: 'linux', home: '/', root: '/', user: 'keyboard', wm: null, session, audio: false, input: false }
                : request.op === 'battery' ? null : request.op === 'session_state' ? { notices: [], icons: [] }
                : request.op === 'fs' ? request.request.op === 'list' ? { op: 'list', entries: [] } : { op: 'stat', stat: { kind: 'directory', size: 0, mtime: 0 } } : {}
            window.postMessage({ channel: 'jazu-host', direction: 'to_page', message: { type: 'desktop_result', id, result } }, location.origin)
        })
    }, session)
}

export const test = base.extend({
    page: async ({ page }, use) => {
        const goto = page.goto.bind(page), reload = page.reload.bind(page)
        const ready = async () => {
            // Poll the lifecycle flag without snapshotting the full Sites tree on each retry.
            await page.waitForFunction(() => {
                const main = document.getElementById("main-content")
                return !!main && !main.inert
            }, undefined, { timeout: 30000 })
        }
        page.goto = async (...args) => { const response = await goto(...args); await ready(); return response }
        page.reload = async (...args) => { const response = await reload(...args); await ready(); return response }
        await use(page)
    },
})
