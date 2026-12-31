/** Focused Overview browser suite reuses the existing static desk server and production bundle. */
import { defineConfig } from "@playwright/test"
import desk from "./desk_browser.config.ts"
export default defineConfig({ ...desk, use: { ...desk.use, serviceWorkers: "block" }, testMatch: ["overview_notes.spec.ts", "overview_editor.spec.ts", "research_print.spec.ts", "book_print.spec.ts"], workers: 1, timeout: 120000, outputDir: "../.cache/overview-notes-results" })
