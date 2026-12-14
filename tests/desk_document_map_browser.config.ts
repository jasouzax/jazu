import { defineConfig } from "@playwright/test"
export default defineConfig({
    testDir: ".", testMatch: "desk_document_map.spec.ts", workers: 1, timeout: 90000,
    use: { baseURL: "http://127.0.0.1:8127", channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL, serviceWorkers: "block" },
    webServer: { command: "node src/main.ts -m --out dist-review -ss :8127 --out dist-review", url: "http://127.0.0.1:8127/", reuseExistingServer: !process.env.CI, timeout: 600000 },
    outputDir: "../.cache/document-map-results", reporter: "line",
})
