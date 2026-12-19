import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build_cloud_site } from "../../../../src/action/cloud.ts"
import { stage_pages } from "../../../../src/action/cloud/publish.ts"

test("cloud builds and stages its own output while the LAN output is replaced", { timeout: 120000 }, async (t) => {
    const root = mkdtempSync(join(tmpdir(), "jazu-cloud-output-"))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    mkdirSync(join(root, "content"))
    mkdirSync(join(root, "dist"))
    writeFileSync(join(root, "dist/owner.txt"), "LAN output belongs to its own builder")
    writeFileSync(
        join(root, "config.json"),
        JSON.stringify({
            base_url: "https://example.com",
            languages: { en: {} },
            default_language: "en",
            themes: ["basic"],
            default_theme: "basic"
        })
    )
    writeFileSync(
        join(root, "content/site.xml"),
        '<page path="/" name="Home"><hero name="Home"/></page><theme name="basic"><style>body{color:black}</style></theme>'
    )
    const built = await build_cloud_site(root, { date: "2026-12-20" })
    assert.equal(readFileSync(join(root, "dist/owner.txt"), "utf8"), "LAN output belongs to its own builder")
    assert.equal(built.out, join(root, "dist-cloud"))
    assert(built.result.pages > 0)
    // A LAN rebuild may prune or replace dist between the cloud build and staging.
    rmSync(join(root, "dist"), { recursive: true })
    mkdirSync(join(root, "dist"))
    const stage = stage_pages(root, built.out)
    assert(existsSync(join(stage.pages, "index.html")))
    const files = JSON.parse(readFileSync(join(built.out, ".jazu_output.json"), "utf8")) as string[]
    for (const name of files.filter((name) => name.endsWith(".css"))) assert(existsSync(join(stage.pages, name)))
    const selected = await build_cloud_site(root, { out: "dist-selected", date: "2026-12-20" })
    assert.equal(selected.out, join(root, "dist-selected"))
})
