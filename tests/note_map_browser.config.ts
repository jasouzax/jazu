/** Shared note body/video and canvas-map footer regressions use the production desktop bundle. */
import { defineConfig } from "@playwright/test"
import desk from "./desk_browser.config.ts"
export default defineConfig({ ...desk, use: { ...desk.use, actionTimeout: 15000 }, testMatch: ["note_media.spec.ts", "desk_map_modes.spec.ts", "overview_notes.spec.ts", "overview_editor.spec.ts", "book_print.spec.ts"], workers: 1, timeout: 150000, outputDir: "../.cache/note-map-browser-results" })
