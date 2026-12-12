import { defineConfig } from "@playwright/test"
import loading from "./loading_browser.config.ts"
export default defineConfig({ ...loading, testMatch: ["qa_review_00.spec.ts", "desk_move.spec.ts", "expertise_browser.spec.ts", "desk_map_modes.spec.ts"], timeout: 60000, outputDir: "../.cache/qa-review-00" })
