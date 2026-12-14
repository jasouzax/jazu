import { defineConfig } from "@playwright/test"
import base from "./desk_document_map_browser.config.ts"
export default defineConfig({ ...base, testMatch: "desk_chrome.spec.ts",
    use: { ...base.use, viewport: { width: 1440, height: 900 }, launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } },
    outputDir: "../.cache/desk-chrome-results",
})
