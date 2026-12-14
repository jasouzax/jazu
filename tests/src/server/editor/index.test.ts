import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { Editor, serialize_content } from "../../../../src/server/editor/index.ts"
import { personal_server } from "../../../../src/server/repo/index.ts"
import { serve } from "../../../../src/action/serve/http.ts"
import { sign_origin } from "../../../../shared/sign.ts"
import { once } from "node:events"
import type { Editor_Page } from "../../../../shared/content/editor.ts"

function fixture() {
    const root = mkdtempSync(join(tmpdir(), "jazu-editor-")), content = join(root, "content")
    mkdirSync(content); writeFileSync(join(root, ".gitignore"), ".cache/\ndist-editor/\ndist-editor-previous/\n"); writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} } }))
    writeFileSync(join(content, "pages.xml"), '<page path="/" lang="en" name="Home"><hero name="Home" info="Before"/></page>\n<page path="/privacy" lang="en" name="Privacy"><hero name="Privacy"/></page>\n<page path="/privacy" lang="ja" name="Japanese"><hero name="Japanese"/></page>')
    const git = (args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim()
    git(["init", "-b", "feat/editor-test"]); git(["config", "user.name", "Editor Test"]); git(["config", "user.email", "editor@example.test"])
    git(["add", "."]); git(["commit", "-m", "fixture"])
    return { root, git, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}
test("editor commits only content on its starting branch, preserves translations and rejects stale edits", async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        const source = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        writeFileSync(join(f.root, "unrelated.txt"), "staged draft"); f.git(["add", "unrelated.txt"])
        const blocks = source.blocks!; blocks[0].attrs.info = 'Changed < & "'
        await editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Privacy policy", info: "Description", blocks })
        assert.equal(f.git(["log", "-1", "--format=%s"]), "content(/privacy): edited through website")
        assert.equal(f.git(["branch", "--show-current"]), "feat/editor-test")
        assert.equal(f.git(["show", "--format=", "--name-only", "HEAD"]), "content/pages.xml")
        assert.match(f.git(["status", "--porcelain"]), /A  unrelated.txt/)
        assert.match(readFileSync(join(f.root, "content/pages.xml"), "utf8"), /name="Japanese"/)
        await assert.rejects(editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Stale", info: "", blocks }), /changed/)
        const fresh = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        assert.equal(fresh.blocks![0].attrs.info, 'Changed < & "')
    } finally { f.cleanup() }
})
test("nested page creation blocks parent deletion and failed builds roll content back", async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        await editor.command({ action: "create", path: "/privacy/child", lang: "en", name: "Child", info: "", blocks: [] })
        let page = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await assert.rejects(editor.command({ action: "delete", path: "/privacy", lang: "en", revision: page.revision }), /child pages/)
        const child = await editor.command({ action: "read", path: "/privacy/child", lang: "en" }) as Editor_Page
        await editor.command({ action: "delete", path: "/privacy/child", lang: "en", revision: child.revision })
        const before = f.git(["rev-parse", "HEAD"]), bytes = readFileSync(join(f.root, "content/pages.xml"), "utf8")
        editor.build = async () => { throw new Error("Synthetic build failure") }
        page = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await assert.rejects(editor.command({ action: "edit", path: "/privacy", lang: "en", revision: page.revision, name: "Broken", info: "", blocks: [] }), /Synthetic build failure/)
        assert.equal(readFileSync(join(f.root, "content/pages.xml"), "utf8"), bytes)
        assert.equal(f.git(["rev-parse", "HEAD"]), before)
        assert.equal(f.git(["status", "--porcelain"]), "")
        await assert.rejects(editor.command({ action: "create", path: "/../escape", lang: "en", name: "Escape", info: "", blocks: [] }), /Invalid page/)
        await assert.rejects(editor.command({ action: "create", path: "/missing/child", lang: "en", name: "Missing", info: "", blocks: [] }), /parent page/)
        await assert.rejects(editor.command({ action: "create", path: "/sitemap", lang: "en", name: "Sitemap", info: "", blocks: [] }), /already exists/)
    } finally { f.cleanup() }
})
test("content serialization preserves mixed text and escapes owner-authored attributes", () => {
    assert.equal(serialize_content({ tag: "hero", attrs: { name: '<"&' }, text: "Hello world", parts: ["Hello ", 0, "!"], children: [{ tag: "strong", attrs: {}, text: "world", children: [] }] }), '<hero name="&lt;&quot;&amp;">Hello <strong>world</strong>!</hero>')
})

test("failed builds preserve concurrent source edits and their staged index entries", async () => {
    const f = fixture()
    try {
        const path = join(f.root, "content/pages.xml"), outside = '<page path="/" name="Concurrent edit"/>'
        const editor = new Editor(f.root, async () => { writeFileSync(path, outside); f.git(["add", "content/pages.xml"]); throw new Error("Concurrent change") })
        const source = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await assert.rejects(editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Edited", info: "", blocks: source.blocks }), /Concurrent change/)
        assert.equal(readFileSync(path, "utf8"), outside)
        assert.equal(f.git(["show", ":content/pages.xml"]), outside)
    } finally { f.cleanup() }
})

test("a concurrent change to another content file cannot enter the committed build", async () => {
    const f = fixture()
    try {
        const path = join(f.root, "content/pages.xml"), before = readFileSync(path, "utf8"), head = f.git(["rev-parse", "HEAD"])
        const editor = new Editor(f.root, async () => { writeFileSync(join(f.root, "content/outside.xml"), '<page path="/outside" name="Outside draft"/>') })
        const source = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await assert.rejects(editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Edited", info: "", blocks: source.blocks }), /Other content changed/)
        assert.equal(readFileSync(path, "utf8"), before)
        assert.equal(f.git(["rev-parse", "HEAD"]), head)
        assert.match(readFileSync(join(f.root, "content/outside.xml"), "utf8"), /Outside draft/)
    } finally { f.cleanup() }
})

test("signed HTTP operations are polled, replay-protected and replace the served build after committing", async () => {
    const f = fixture(), secret = "test-secret".repeat(4)
    const out = join(f.root, "dist-test"), stage = join(f.root, "dist-editor")
    mkdirSync(out); writeFileSync(join(out, "index.html"), "previous website")
    const editor = new Editor(f.root, async () => { mkdirSync(stage, { recursive: true }); writeFileSync(join(stage, "index.html"), "new website") }, out)
    const origin = personal_server({ secret, repositories: {}, editor, roles: ["editor"], host: "127.0.0.1", port: 0 }), website = serve(out, 0, "127.0.0.1")
    try {
        await Promise.all([once(origin, "listening"), once(website, "listening")])
        const url = `http://127.0.0.1:${(origin.address() as any).port}/editor`, site = `http://127.0.0.1:${(website.address() as any).port}`
        const request = async (input: unknown) => { const body = JSON.stringify(input), headers = await sign_origin(new Request(url, { method: "POST", body }), secret, "editor-owner"); return new Request(url, { method: "POST", headers, body }) }
        const read = { action: "read", path: "/privacy", lang: "en" }
        assert.equal((await fetch(url, { method: "POST", body: "{}" })).status, 401)
        const signed = await request(read), replay = signed.clone()
        const response = await fetch(signed), source = (await response.json() as any).data
        assert.equal(response.status, 200); assert(source.editable)
        assert.equal((await fetch(replay)).status, 401)
        assert.equal(await (await fetch(site)).text(), "previous website")
        const operation = (await (await fetch(await request({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Updated", info: "", blocks: source.blocks }))).json() as any).data
        assert(operation.job)
        await editor.queue
        const job = (await (await fetch(await request({ action: "status", path: "/privacy", lang: "en", operation: operation.job }))).json() as any).data
        assert.equal(job.state, "done")
        assert.equal(await (await fetch(site)).text(), "new website")
        assert.equal(f.git(["log", "-1", "--format=%s"]), "content(/privacy): edited through website")
    } finally {
        await Promise.all([new Promise<void>(resolve => { origin.close(() => resolve()); origin.closeAllConnections() }), new Promise<void>(resolve => { website.close(() => resolve()); website.closeAllConnections() })]); f.cleanup()
    }
})
