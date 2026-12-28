import { test, expect } from './desk_fixture.ts'
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

test('local Versions shows packed commit items and nests feature commits under their merge', async ({ page }) => {
    const root = mkdtempSync(join(tmpdir(), 'jazu-version-browser-'))
    try {
        const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
        git('init', '--initial-branch=main'); git('config', 'user.name', 'Browser author'); git('config', 'user.email', 'browser@example.invalid')
        writeFileSync(join(root, 'base'), 'base'); git('add', '.'); git('commit', '-m', 'Initial')
        git('checkout', '-b', 'feature'); writeFileSync(join(root, 'feature'), 'feature'); git('add', '.'); git('commit', '-m', 'Feature item')
        git('checkout', 'main'); git('merge', '--no-ff', 'feature', '-m', 'Merge feature'); git('gc', '--prune=now')
        const head = git('rev-parse', 'HEAD'), gitdir = join(root, '.git')
        const files = readdirSync(gitdir, { recursive: true }).map(String).filter(name => statSync(join(gitdir, name)).isFile()).map(name => ({ name: name.replace(/\\/g, '/'), bytes: readFileSync(join(gitdir, name)).toString('base64') }))
        await page.addInitScript(files => {
            ;(window as any).repo_ready = (async () => {
                const fixture = await (await navigator.storage.getDirectory()).getDirectoryHandle('version-fixture', { create: true })
                const root = await fixture.getDirectoryHandle('.git', { create: true })
                for (const file of files) {
                    let folder = root; const parts = file.name.split('/')
                    for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true })
                    const writer = await (await folder.getFileHandle(parts.at(-1)!, { create: true })).createWritable()
                    await writer.write(Uint8Array.from(atob(file.bytes), char => char.charCodeAt(0))); await writer.close()
                }
            })()
        }, files)
        let reads = 0
        page.on('request', request => { if (request.url().includes('/assets/git-history.json')) reads++ })
        await page.goto('/desk'); await page.evaluate(() => (window as any).repo_ready)
        expect(reads).toBe(0)
        if (!await page.locator('#head_menu').evaluate(node => (node as HTMLDetailsElement).open)) await page.locator('#head_menu > summary').click()
        await page.locator('.desk_side_tabs_drop[data-path="file:///"] > summary').click()
        for (const path of ['/home', '/home/user']) {
            const item = page.locator(`.desk_side_page[data-path="file:///"] .desk_side_item[data-path="${path}"] > details`)
            if (!await item.evaluate(node => (node as HTMLDetailsElement).open)) await item.locator(':scope > summary').click()
        }
        await page.locator('.desk_side_item[data-path="/home/user/version-fixture"] > details > summary').click()
        const tab = page.locator('[data-menu-kind="versions"]:not([hidden])')
        await expect(tab.locator('[data-version-icon]')).toHaveCount(1)
        await expect(tab.locator('[data-version-icon]')).toHaveText(await page.locator("#desk_data").evaluate(node => JSON.parse(node.textContent!).icons.code))
        await tab.locator('summary').click()
        const panel = page.locator('.desk_side_page[data-path="desk:versions"]')
        await expect(panel.locator('.version_entries > .desk_side_item')).toHaveCount(2)
        const merge = panel.locator('.version_entries > .desk_side_item').first()
        await expect(merge.locator(':scope > details > summary .desk_side_item_name')).toHaveText('Merge feature')
        await expect(merge.locator(':scope > details > .desk_side_item_body')).toContainText('browser@example.invalid')
        await expect(merge.locator(':scope > details > .desk_side_item_body')).toContainText(head)
        await expect(merge.locator(':scope > details > .desk_side_item_body time')).toBeVisible()
        await expect(merge.locator('.desk_side_item_sub .desk_side_item_name')).toHaveText('Feature item')
        expect(reads).toBe(1)
    } finally { rmSync(root, { recursive: true, force: true }) }
})
