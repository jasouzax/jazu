import { defineConfig } from "@playwright/test"
export default defineConfig({ testDir: ".", testMatch: "cms_manager.spec.ts", workers: 1, timeout: 60000, use: { actionTimeout: 5000, channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || "chrome" }, outputDir: "../.cache/cms-manager-results", reporter: "line" })
