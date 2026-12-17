import { defineConfig } from "@playwright/test"
import { fileURLToPath } from "node:url"
export default defineConfig({
    testDir: ".", testMatch: "general_improvements.spec.ts", workers: 1, timeout: 90000,
    use: { baseURL: "http://127.0.0.1:8127", viewport: { width: 1440, height: 900 }, serviceWorkers: "block" },
    webServer: { command: "node src/main.ts -m --out dist-review -ss :8127 --out dist-review", cwd: fileURLToPath(new URL("../", import.meta.url)), url: "http://127.0.0.1:8127/", reuseExistingServer: !process.env.CI, timeout: 600000 },
    outputDir: "../.cache/general-improvements-results", reporter: "line",
})
