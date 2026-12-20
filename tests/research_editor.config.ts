import { defineConfig } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('../', import.meta.url))
mkdirSync(join(root, '.cache'), { recursive: true }); writeFileSync(join(root, '.cache/research-editor-browser.env'), '')
export default defineConfig({testDir:'.',testMatch:'research_editor.spec.ts',workers:1,timeout:90000,use:{baseURL:'http://127.0.0.1:8130',viewport:{width:1440,height:1000},serviceWorkers:'block'},webServer:{command:'node src/main.ts -m --out dist-research-review -ss :8130 --out dist-research-review --env .cache/research-editor-browser.env',cwd:root,url:'http://127.0.0.1:8130',reuseExistingServer:!process.env.CI,timeout:600000},outputDir:'../.cache/research-editor-results',reporter:'line'})
