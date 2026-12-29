import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { build_site } from "../../../engine/build/build.ts"
import { snapshot_output } from "../../../src/server/editor/output.ts"
import { write_files } from "../../../engine/build/write.ts"

test("known output hashes repair same-size stale bytes instead of publishing an inconsistent snapshot", () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-output-repair-"))
    try {
        const files = new Map([["nav.json", "correct"]]), first = write_files(root, files), known = { "out:nav.json": first.hashes["nav.json"] }
        writeFileSync(join(root, "nav.json"), "corrupt")
        assert.deepEqual(write_files(root, files, known).written, ["nav.json"])
        assert.equal(readFileSync(join(root, "nav.json"), "utf8"), "correct")
        assert.deepEqual(write_files(root, files, known).written, [])
    } finally { rmSync(root, { recursive: true, force: true }) }
})

test("file builds reuse global assets, preserve other pages and match a complete build including offline revisions", { timeout: 180000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-target-build-"))
    const put = (path: string, text: string) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text) }
    const options = { root, out: join(root, "dist"), mode: "production" as const, force: false, build_date: new Date("2026-12-20"), only_check: false }
    const page = (path: string, body: string) => `<page path="${path}" name="Privacy" info="Privacy description"><hero name="Privacy" info="${body}"/></page>`
    try {
        put("config.json", JSON.stringify({ base_url: "https://example.test", languages: { en: {} }, default_language: "en", themes: ["basic"], default_theme: "basic", pwa: { enabled: true } }))
        put("content/themes.xml", '<theme name="basic"><style>body{color:black}</style></theme>')
        put("content/home.xml", '<page path="/" name="Home"><hero name="Home"/></page>')
        put("content/privacy.xml", page("/privacy", "Before"))
        const first = await build_site(options), home = readFileSync(join(root, "dist/index.html"), "utf8")
        put("content/privacy.xml", page("/privacy", "After"))
        const scoped = await build_site({ ...options, on: "content/privacy.xml" })
        assert.equal(scoped.targeted, true, scoped.fallback ?? ""); assert.equal(scoped.skipped, first.pages - 1)
        assert.match(readFileSync(join(root, "dist/privacy/index.html"), "utf8"), /After/)
        assert.equal(readFileSync(join(root, "dist/index.html"), "utf8"), home)
        assert(!scoped.written.some(name => name.startsWith("assets/runtime/") || name.startsWith("assets/themes/") || name === "index.html"))
        await build_site({ ...options, out: join(root, "dist-reference") })
        const manifest = JSON.parse(readFileSync(join(root, "dist-reference/.jazu_output.json"), "utf8")) as string[]
        for (const name of manifest) assert.deepEqual(readFileSync(join(root, "dist", name)), readFileSync(join(root, "dist-reference", name)), name)
        put("content/privacy.xml", page("/renamed", "After"))
        const renamed = await build_site({ ...options, on: "content/privacy.xml" })
        assert.equal(renamed.targeted, true, renamed.fallback ?? "")
        assert(!existsSync(join(root, "dist/privacy/index.html"))); assert(!existsSync(join(root, "dist/privacy/index.json")))
        assert(existsSync(join(root, "dist/renamed/index.html")))
        assert(!readFileSync(join(root, "dist/offline.json"), "utf8").includes('/privacy/index.html'))
        assert.equal((await build_site({ ...options, on: "content/privacy.xml" })).skipped, first.pages)
        put("content/themes.xml", '<theme name="basic"><style>body{color:purple}</style></theme>')
        const fallback = await build_site({ ...options, on: "content/privacy.xml" })
        assert(!fallback.targeted); assert.match(fallback.fallback!, /another input/)
        await assert.rejects(build_site({ ...options, on: "config.json" }), /inside content/)
        await assert.rejects(build_site({ ...options, on: "content/missing.xml" }), /inside content/)
    } finally { rmSync(root, { recursive: true, force: true }) }
})

test("staged output writes never mutate the served snapshot's linked bytes", () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-output-snapshot-"))
    try {
        mkdirSync(join(root, "dist")); writeFileSync(join(root, "dist/index.html"), "old")
        writeFileSync(join(root, "dist/.jazu_output.json"), '["index.html"]')
        snapshot_output(root, "dist", "dist-editor")
        write_files(join(root, "dist-editor"), new Map([["index.html", "new"]]))
        assert.equal(readFileSync(join(root, "dist/index.html"), "utf8"), "old")
        assert.equal(readFileSync(join(root, "dist-editor/index.html"), "utf8"), "new")
        writeFileSync(join(root, "dist-editor/.jazu_output.json"), "[]")
        assert.equal(readFileSync(join(root, "dist/.jazu_output.json"), "utf8"), '["index.html"]')
        assert.throws(() => snapshot_output(root, "dist", "dist"), /separate/)
    } finally { rmSync(root, { recursive: true, force: true }) }
})
