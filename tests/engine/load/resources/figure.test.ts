import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolve_config } from "../../../../shared/config.ts"
import { load_site } from "../../../../engine/load/model.ts"
import { new_diagnostics } from "../../../../shared/diag.ts"
const image = (path: string) => JSON.stringify({ version: 1, positions: {}, routes: {}, decorations: [{ id: "image", kind: "image", x: 0, y: 0, width: 160, height: 80, text: "", color: "primary", image: path }] }).replace(/&/g, "&amp;").replace(/"/g, "&quot;")
const project = (id: string, body: string, private_ = false) => `<project id="${id}" name="Diagram" date="2026"${private_ ? ' private="true"' : ""}><research><point name="Figure">${body}</point></research></project>`
function fixture(body: string) {
    const root = mkdtempSync(join(tmpdir(), "jazu-figure-resources-"))
    mkdirSync(join(root, "content/assets"), { recursive: true })
    writeFileSync(join(root, "content/assets/image.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>')
    writeFileSync(join(root, "content/site.xml"), '<theme name="basic"><style>body {color:black}</style></theme>' + body)
    const diag = new_diagnostics(), model = load_site(root, resolve_config({ base_url: "https://example.test", languages: { en: {} }, default_language: "en", themes: ["basic"], default_theme: "basic" }), diag, new Date("2026-12-20"))
    return { root, diag, model, close: () => rmSync(root, { recursive: true, force: true }) }
}
test("figure drawing images are published and rewritten like other content resources", () => {
    const f = fixture(project("drawing", `<fig><map drawing="${image("/assets/image.svg")}"/></fig>`))
    try { assert.deepEqual(f.diag.errors, []); assert([...f.model.resources.keys()].some(key => /^\/assets\/media\/.+\.svg$/.test(key))) } finally { f.close() }
})
test("private figure images cannot be republished through a public drawing", () => {
    const f = fixture(project("hidden", '<fig src="/assets/image.svg"/>', true) + project("drawing", `<fig><map drawing="${image("/assets/image.svg")}"/></fig>`))
    try { assert(f.diag.errors.some(error => /private content/.test(error))) } finally { f.close() }
})
test("figure drawing image paths cannot escape authored content", () => {
    const f = fixture(project("drawing", `<fig><map drawing="${image("../../escape.svg")}"/></fig>`))
    try { assert(f.diag.errors.some(error => /escapes content/.test(error))) } finally { f.close() }
})
