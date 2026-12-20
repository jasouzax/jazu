import { defineConfig } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('../', import.meta.url))
mkdirSync(join(root, '.cache'), { recursive: true })
writeFileSync(join(root, '.cache/overview-browser.env'), '')
export default defineConfig({
    testDir: '.', testMatch: 'overview_editor.spec.ts', workers: 1, timeout: 90000,
    use: { baseURL: 'http://127.0.0.1:8128', viewport: { width: 1600, height: 1000 }, serviceWorkers: 'block' },
    webServer: { command: 'node src/main.ts -m --out dist-overview-review -ss :8128 --out dist-overview-review --env .cache/overview-browser.env', cwd: root, url: 'http://127.0.0.1:8128', reuseExistingServer: !process.env.CI, timeout: 600000 },
    outputDir: '../.cache/overview-browser-results', reporter: 'line',
})
