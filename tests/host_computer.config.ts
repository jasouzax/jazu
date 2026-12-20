import { defineConfig } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('../', import.meta.url))
mkdirSync(join(root, '.cache'), { recursive: true })
writeFileSync(join(root, '.cache/host-computer-browser.env'), '')
export default defineConfig({
    testDir: '.', testMatch: 'host_computer.spec.ts', workers: 1, timeout: 90000,
    use: { baseURL: 'http://127.0.0.1:8129', viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' },
    webServer: { command: 'node src/main.ts -m --out dist-host-review -ss :8129 --out dist-host-review --env .cache/host-computer-browser.env', cwd: root, url: 'http://127.0.0.1:8129', reuseExistingServer: !process.env.CI, timeout: 600000 },
    outputDir: '../.cache/host-computer-browser-results', reporter: 'line',
})
