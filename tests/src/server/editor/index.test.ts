import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { execFileSync } from "node:child_process"
import { Editor, serialize_content } from "../../../../src/server/editor/index.ts"
import { personal_server } from "../../../../src/server/repo/index.ts"
import { serve } from "../../../../src/action/serve/http.ts"
import { sign_origin } from "../../../../shared/sign.ts"
import { once } from "node:events"
import type { Editor_Page, Editor_Research } from "../../../../shared/content/editor.ts"
import { build_site } from "../../../../engine/build/build.ts"

function fixture(ignore_content = false) {
    const root = mkdtempSync(join(tmpdir(), "jazu-editor-")), content = join(root, "content")
    mkdirSync(content); writeFileSync(join(root, ".gitignore"), `.server/\n.cache/\ndist*/\n${ignore_content ? "content/\n" : ""}`); writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} } }))
    writeFileSync(join(content, "pages.xml"), '<page path="/" lang="en" name="Home"><hero name="Home" info="Before"/></page>\n<page path="/privacy" lang="en" name="Privacy"><hero name="Privacy"/></page>\n<page path="/privacy" lang="ja" name="Japanese"><hero name="Japanese"/></page>')
    const git = (args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim()
    git(["init", "-b", "feat/editor-test"]); git(["config", "user.name", "Editor Test"]); git(["config", "user.email", "editor@example.test"])
    git(["add", "."]); git(["commit", "-m", "fixture"])
    return { root, git, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

async function publish(editor: Editor, extra = {}) {
    const draft = await editor.command({ action: "drafts", path: "/", lang: "en", ...extra }) as any
    return editor.command({ action: "publish", path: "/", lang: "en", revision: draft.revision, ...extra })
}

for (const nested_git of [false, true]) test(`project publication preserves ignored content${nested_git ? " and its independent Git repository" : ""}`, { timeout: 600000 }, async () => {
    const f = fixture(true), content = join(f.root, "content")
    try {
        writeFileSync(join(f.root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} }, default_language: "en", themes: ["basic"], default_theme: "basic" }))
        writeFileSync(join(content, "theme.xml"), '<theme name="basic"><style>body{color:black}</style></theme>')
        mkdirSync(join(content, "media")); writeFileSync(join(content, "media", "original.bin"), Buffer.from([0, 255, 13, 10]))
        writeFileSync(join(content, ".jazu-desktop.json"), '{"owner":"retained"}')
        f.git(["add", "config.json"]); f.git(["commit", "-m", "configure ignored content fixture"])
        if (nested_git) {
            const git = (args: string[]) => execFileSync("git", ["-C", content, ...args], { windowsHide: true, stdio: "pipe" })
            git(["init", "-b", "main"]); git(["config", "user.name", "Content Test"]); git(["config", "user.email", "content@example.test"])
            git(["add", "."]); git(["commit", "-m", "content baseline"])
        }
        const before = new Map(readdirSync(content, { recursive: true, withFileTypes: true }).filter(item => item.isFile()).map(item => {
            const file = join(item.parentPath, item.name)
            return [relative(content, file), readFileSync(file)] as const
        }))
        const head = f.git(["rev-parse", "HEAD"])
        mkdirSync(join(f.root, "dist/privacy"), { recursive: true })
        writeFileSync(join(f.root, "dist/index.html"), "Published home")
        writeFileSync(join(f.root, "dist/privacy/index.html"), "Published privacy")
        writeFileSync(join(f.root, "dist/.jazu_output.json"), JSON.stringify(["index.html", "privacy/index.html"]))
        const editor = new Editor(f.root)
        await editor.command({ action: "create", target: "project", project: "tzx", path: "/projects/tzx", lang: "en", name: "TZX", info: "Programming language" })
        assert(!existsSync(join(content, "cms-project-tzx.xml")), "creation must remain a private draft")
        await publish(editor)
        for (const [name, bytes] of before) assert.deepEqual(readFileSync(join(content, name)), bytes, `publication changed content/${name}`)
        const after = readdirSync(content, { recursive: true, withFileTypes: true }).filter(item => item.isFile()).map(item => relative(content, join(item.parentPath, item.name)))
        assert.deepEqual(after.sort(), [...before.keys(), "cms-project-tzx.xml"].sort())
        assert.match(readFileSync(join(content, "cms-project-tzx.xml"), "utf8"), /<project id="tzx"/)
        assert(existsSync(join(f.root, "dist/projects/tzx/index.html")))
        assert(existsSync(join(f.root, "dist/privacy/index.html")))
        assert.equal(f.git(["rev-parse", "HEAD"]), head, "ignored content must not create a website commit")
        assert.equal(f.git(["status", "--porcelain"]), "")
    } finally { f.cleanup() }
})

test("page and Overview drafts share one background build and retain served bytes until Publish", { timeout: 180000 }, async () => {
    const f = fixture()
    try {
        writeFileSync(join(f.root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} }, default_language: "en", themes: ["basic"], default_theme: "basic" }))
        writeFileSync(join(f.root, "content/theme.xml"), '<theme name="basic"><style>body{color:black}</style></theme>')
        writeFileSync(join(f.root, "content/project.xml"), '<project id="alpha" name="Alpha" date="2026"><research><point name="Introduction"><p>Before</p></point></research></project>')
        f.git(["add", "."]); f.git(["commit", "-m", "build fixture"])
        await build_site({ root: f.root, out: join(f.root, "dist"), mode: "production", force: false, build_date: new Date(), only_check: false })
        const editor = new Editor(f.root), build = editor.build, scoped: boolean[] = [], targets: string[] = []
        editor.build = async (file, overlay) => {
            targets.push(file)
            const before = readFileSync(join(f.root, "dist/privacy/index.html"), "utf8"), result = await build(file, overlay)
            assert.equal(readFileSync(join(f.root, "dist/privacy/index.html"), "utf8"), before, "staging cannot change the served page")
            assert(result); scoped.push(result.targeted === true); assert.equal(result.targeted, false)
            assert(result.worker_pid && result.worker_pid !== process.pid, "compilation must run outside the editor HTTP process")
            return result
        }
        const page = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await editor.command({ action: "edit", path: "/privacy", lang: "en", revision: page.revision, name: page.name!, info: page.info!, blocks: [{ tag: "hero", attrs: { name: "Updated body" }, text: "", children: [] }] })
        assert(!readFileSync(join(f.root, "dist/privacy/index.html"), "utf8").includes("Updated body"))
        const preview = await editor.command({ action: "preview", path: "/privacy", lang: "en" }) as any
        assert.match(JSON.stringify(preview.payload), /Updated body/)
        const missing = await editor.command({ action: "preview", path: "/missing-draft-route", lang: "en" }) as any
        assert.equal(missing.payload.path, "/404")
        const research = await editor.command({ action: "read", target: "research", project: "alpha", path: "/", lang: "en" }) as Editor_Research
        const blocks = research.blocks!; blocks[0].children[0].text = "Updated research"; blocks[0].children[0].parts = undefined
        await editor.command({ action: "edit", target: "research", project: "alpha", path: "/", lang: "en", revision: research.revision, blocks })
        assert.deepEqual(targets, [])
        await publish(editor)
        assert.match(readFileSync(join(f.root, "dist/privacy/index.html"), "utf8"), /Updated body/)
        assert(!readFileSync(join(f.root, "dist-editor-previous/privacy/index.html"), "utf8").includes("Updated body"))
        assert.deepEqual(scoped, [false]); assert.deepEqual(targets, [""])
        assert.equal(f.git(["rev-list", "--count", "HEAD"]), "3")
        assert.equal(f.git(["status", "--porcelain"]), "")
    } finally { f.cleanup() }
})
test("editor commits only content on its starting branch, preserves translations and rejects stale edits", async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        const source = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        writeFileSync(join(f.root, "unrelated.txt"), "staged draft"); f.git(["add", "unrelated.txt"])
        const blocks = source.blocks!; blocks[0].attrs.info = 'Changed < & "'
        await editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Privacy policy", info: "Description", blocks })
        assert.equal(f.git(["log", "-1", "--format=%s"]), "fixture")
        await publish(editor)
        assert.equal(f.git(["log", "-1", "--format=%s"]), "feat(content): publish website drafts")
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
        await editor.command({ action: "edit", path: "/privacy", lang: "en", revision: page.revision, name: "Broken", info: "", blocks: [] })
        await assert.rejects(publish(editor), /Synthetic build failure/)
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

test("drafts persist per identity, allow other users during compilation and publish a frozen batch once", async () => {
    const f = fixture()
    let release!: () => void, entered!: () => void
    const started = new Promise<void>(done => { entered = done }), blocked = new Promise<void>(done => { release = done })
    try {
        let builds = 0
        const editor = new Editor(f.root, async (_, overlay) => { builds++; assert.equal(overlay?.size, 1); entered(); await blocked })
        const base = { path: "/privacy", lang: "en", editor_user: "alice" }
        const source = await editor.command({ ...base, action: "read" }) as Editor_Page
        const head = f.git(["rev-parse", "HEAD"]), original = readFileSync(join(f.root, "content/pages.xml"), "utf8")
        await editor.command({ ...base, action: "edit", revision: source.revision, name: "Alice private", info: "", blocks: [] })
        const fresh = await new Editor(f.root, async () => {}).command({ ...base, action: "read" }) as Editor_Page
        assert.equal(fresh.name, "Alice private")
        assert.equal((await editor.command({ ...base, editor_user: "bob", action: "read" }) as Editor_Page).name, "Privacy")
        assert.equal(readFileSync(join(f.root, "content/pages.xml"), "utf8"), original)
        assert.equal(f.git(["rev-parse", "HEAD"]), head); assert.equal(f.git(["status", "--porcelain"]), "")
        const publication = publish(editor, { editor_user: "alice" }); await started
        const bob = await editor.command({ ...base, editor_user: "bob", action: "read" }) as Editor_Page
        await editor.command({ ...base, editor_user: "bob", action: "edit", revision: bob.revision, name: "Bob private", info: "", blocks: [] })
        assert.equal(readFileSync(join(f.root, "content/pages.xml"), "utf8"), original)
        await assert.rejects(editor.command({ ...base, action: "edit", revision: fresh.revision, name: "Too late", info: "", blocks: [] }), /Publication is in progress/)
        release(); await publication
        assert.equal(builds, 1); assert.equal(f.git(["rev-list", "--count", "HEAD"]), "2")
        assert.equal((await editor.command({ ...base, action: "drafts" }) as any).pending, 0)
        assert.equal((await editor.command({ ...base, editor_user: "bob", action: "read" }) as Editor_Page).name, "Bob private")
        await assert.rejects(publish(editor, { editor_user: "bob" }), /Content changed/)
        assert.equal((await editor.command({ ...base, editor_user: "bob", action: "drafts" }) as any).pending, 1)
    } finally { release?.(); f.cleanup() }
})

test("publication recovery retries the output swap without rebuilding or creating a second commit", async () => {
    const f = fixture()
    try {
        let builds = 0
        const editor = new Editor(f.root, async () => { builds++ })
        const source = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Recovered", info: "", blocks: [] })
        editor.swap_output = async () => { throw new Error("Output busy") }
        await assert.rejects(publish(editor), /Output busy/)
        assert.equal((await editor.command({ action: "drafts", path: "/", lang: "en" }) as any).pending, 1)
        const current = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await assert.rejects(editor.command({ action: "edit", path: "/privacy", lang: "en", revision: current.revision, name: "Another edit", info: "", blocks: [] }), /Retry Publish/)
        editor.swap_output = async () => {}
        await publish(editor)
        assert.equal(builds, 1); assert.equal(f.git(["rev-list", "--count", "HEAD"]), "2")
    } finally { f.cleanup() }
})

test("publication jobs and draft metadata cannot be read by another identity", async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        const job = editor.submit({ action: "read", path: "/privacy", lang: "en", editor_user: "alice" }) as any
        await editor.queue
        assert.throws(() => editor.status(job.job, undefined, "bob"), /unavailable/)
        assert.equal((editor.status(job.job, undefined, "alice") as any).state, "done")
        assert.equal((await editor.command({ action: "drafts", path: "/", lang: "en", editor_user: "bob" }) as any).pending, 0)
    } finally { f.cleanup() }
})

test("failed builds preserve concurrent source edits and their staged index entries", async () => {
    const f = fixture()
    try {
        const path = join(f.root, "content/pages.xml"), outside = '<page path="/" name="Concurrent edit"/>'
        const editor = new Editor(f.root, async () => { writeFileSync(path, outside); f.git(["add", "content/pages.xml"]); throw new Error("Concurrent change") })
        const source = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Edited", info: "", blocks: source.blocks })
        await assert.rejects(publish(editor), /Concurrent change/)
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
        await editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Edited", info: "", blocks: source.blocks })
        await assert.rejects(publish(editor), /Content changed/)
        assert.equal(readFileSync(path, "utf8"), before)
        assert.equal(f.git(["rev-parse", "HEAD"]), head)
        assert.match(readFileSync(join(f.root, "content/outside.xml"), "utf8"), /Outside draft/)
    } finally { f.cleanup() }
})

test("a rejected publication commit preserves concurrently staged source changes", async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => {}), outside = '<page path="/" name="External change"/>'
        const source = await editor.command({ action: "read", path: "/privacy", lang: "en" }) as Editor_Page
        await editor.command({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Private", info: "", blocks: [] })
        const git = editor.git_async.bind(editor)
        editor.git_async = async args => {
            if (args[0] === "commit") { writeFileSync(join(f.root, "content/pages.xml"), outside); f.git(["add", "content/pages.xml"]); throw new Error("Rejected commit") }
            return git(args)
        }
        await assert.rejects(publish(editor), /Rejected commit/)
        assert.equal(readFileSync(join(f.root, "content/pages.xml"), "utf8"), outside)
        assert.equal(f.git(["show", ":content/pages.xml"]), outside)
        assert.equal(f.git(["log", "-1", "--format=%s"]), "fixture")
        assert.equal((await editor.command({ action: "drafts", path: "/", lang: "en" }) as any).pending, 1)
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
        const request = async (input: object) => { const body = JSON.stringify({ ...input, editor_user: "signed-owner" }), headers = await sign_origin(new Request(url, { method: "POST", body }), secret, "editor-owner"); return new Request(url, { method: "POST", headers, body }) }
        const read = { action: "read", path: "/privacy", lang: "en" }
        assert.equal((await fetch(url, { method: "POST", body: "{}" })).status, 401)
        const signed = await request(read), replay = signed.clone()
        const response = await fetch(signed), source = (await response.json() as any).data
        assert.equal(response.status, 200); assert(source.editable)
        assert.equal((await fetch(replay)).status, 401)
        assert.equal(await (await fetch(site)).text(), "previous website")
        const saved = (await (await fetch(await request({ action: "edit", path: "/privacy", lang: "en", revision: source.revision, name: "Updated", info: "", blocks: source.blocks }))).json() as any).data
        assert.equal(saved.pending, 1)
        assert.equal(await (await fetch(site)).text(), "previous website")
        const operation = (await (await fetch(await request({ action: "publish", path: "/", lang: "en", revision: saved.revision }))).json() as any).data
        assert(operation.job)
        let job: any
        for (let attempt = 0; attempt < 100; attempt++) {
            job = (await (await fetch(await request({ action: "status", path: "/privacy", lang: "en", operation: operation.job }))).json() as any).data
            if (job.state === "done" || job.state === "failed") break
            await new Promise(done => setTimeout(done, 25))
        }
        assert.equal(job.state, "done")
        assert.equal(await (await fetch(site)).text(), "new website")
        assert.equal(f.git(["log", "-1", "--format=%s"]), "feat(content): publish website drafts")
    } finally {
        await Promise.all([new Promise<void>(resolve => { origin.close(() => resolve()); origin.closeAllConnections() }), new Promise<void>(resolve => { website.close(() => resolve()); website.closeAllConnections() })]); f.cleanup()
    }
})

function project_fixture() {
    const f = fixture()
    writeFileSync(join(f.root, "content/projects.xml"), '<!-- kept? -->\n<project id="study" name="Study" date="2026" collaborators="Mate@Example.com, other@example.com"><research><point name="Intro"><p>Hello</p></point></research></project>\n<project id="plain" name="Plain" date="2026"/>\n<project id="study" lang="ja" name="研究" date="2026"><research/></project>\n')
    f.git(["add", "."]); f.git(["commit", "-m", "projects"])
    return f
}
test("research commands read and replace one project's blocks, commit only that file and reject stale or invalid edits", async () => {
    const f = project_fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        const read = await editor.command({ action: "read", target: "research", project: "study", lang: "en", path: "/", }) as Editor_Research
        assert.equal(read.editable, true); assert.equal(read.blocks![0].attrs.name, "Intro")
        const blocks = [...read.blocks!, { tag: "point", attrs: { name: "More" }, text: "", parts: [0], children: [{ tag: "p", attrs: {}, text: "", parts: ["A ", 0, " <b>"], children: [{ tag: "b", attrs: {}, text: "bold", children: [] }] }] }]
        blocks[1].children[0].parts = ["A ", 0]
        await editor.command({ action: "edit", target: "research", project: "study", lang: "en", path: "/", revision: read.revision, blocks })
        await publish(editor)
        assert.equal(f.git(["log", "-1", "--format=%s"]), "feat(content): publish website drafts")
        assert.equal(f.git(["show", "--format=", "--name-only", "HEAD"]), "content/projects.xml")
        const text = readFileSync(join(f.root, "content/projects.xml"), "utf8")
        assert.match(text, /<point name="More"><p>A <b>bold<\/b><\/p><\/point>/); assert.match(text, /lang="ja" name="研究"/)
        await assert.rejects(editor.command({ action: "edit", target: "research", project: "study", lang: "en", path: "/", revision: read.revision, blocks }), /changed/)
        const fresh = await editor.command({ action: "read", target: "research", project: "study", lang: "en", path: "/" }) as Editor_Research
        await assert.rejects(editor.command({ action: "edit", target: "research", project: "study", lang: "en", path: "/", revision: fresh.revision, blocks: [{ tag: "point", attrs: {}, text: "", children: [] }] }), /name/)
        await assert.rejects(editor.command({ action: "edit", target: "research", project: "study", lang: "en", path: "/", revision: fresh.revision, blocks: [{ tag: "hero", attrs: {}, text: "", children: [] }] }), /not allowed at this Overview root/)
        assert.equal(((await editor.command({ action: "read", target: "research", project: "plain", lang: "en", path: "/" })) as Editor_Research).editable, true)
        assert.equal(((await editor.command({ action: "read", target: "research", project: "study", lang: "ja", path: "/" })) as Editor_Research).blocks!.length, 0)
        assert.equal(f.git(["status", "--porcelain"]), "")
    } finally { f.cleanup() }
})
test("research commands honour the project's collaborator list case-insensitively and owners are unrestricted", async () => {
    const f = project_fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        const base = { action: "read" as const, target: "research" as const, project: "study", lang: "en", path: "/" }
        assert.equal(((await editor.command({ ...base, actor: "mate@example.com", viewer: { email: "mate@example.com", account: true } })) as Editor_Research).editable, true)
        assert.equal(((await editor.command({ ...base, actor: "stranger@example.com" })) as Editor_Research).editable, false)
        assert.equal(((await editor.command(base)) as Editor_Research).editable, true)
        await assert.rejects(editor.command({ ...base, actor: "not an email" }), /identity/)
        const read = await editor.command({ ...base, actor: "other@example.com", viewer: { email: "other@example.com", account: true } }) as Editor_Research
        const blocks = read.blocks!; blocks[0].attrs.name = "Renamed"
        await assert.rejects(editor.command({ ...base, action: "edit", actor: "stranger@example.com", revision: read.revision, blocks }), /access is not granted/)
        await editor.command({ ...base, action: "edit", actor: "other@example.com", viewer: { email: "other@example.com", account: true }, revision: read.revision, blocks })
        await publish(editor, { actor: "other@example.com", viewer: { email: "other@example.com", account: true } })
        assert.match(readFileSync(join(f.root, "content/projects.xml"), "utf8"), /name="Renamed"/)
    } finally { f.cleanup() }
})
test("a failed build rolls research edits back", async () => {
    const f = project_fixture()
    try {
        const editor = new Editor(f.root, async () => { throw new Error("Synthetic build failure") })
        const read = await editor.command({ action: "read", target: "research", project: "study", lang: "en", path: "/" }) as Editor_Research
        const before = readFileSync(join(f.root, "content/projects.xml"), "utf8"), head = f.git(["rev-parse", "HEAD"])
        const blocks = read.blocks!; blocks[0].attrs.name = "Broken"
        await editor.command({ action: "edit", target: "research", project: "study", lang: "en", path: "/", revision: read.revision, blocks })
        await assert.rejects(publish(editor), /Synthetic build failure/)
        assert.equal(readFileSync(join(f.root, "content/projects.xml"), "utf8"), before); assert.equal(f.git(["rev-parse", "HEAD"]), head)
    } finally { f.cleanup() }
})


test("unsaved page preview renders validated changes without creating a draft or writing content", async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => { throw new Error("Preview must not build") })
        await editor.ready
        mkdirSync(editor.out, { recursive: true })
        writeFileSync(join(editor.out, "index.json"), JSON.stringify({ styles: [], theme_styles: {} }))
        const before = readFileSync(join(f.root, "content/pages.xml"), "utf8")
        const input = { action: "preview" as const, path: "/privacy", lang: "en", name: "Unsaved page title", info: "Preview only", blocks: [{ tag: "hero", attrs: { name: "Unsaved hero" }, text: "", children: [] }] }
        const result = await editor.command(input) as any
        assert.match(JSON.stringify(result.payload.main), /Unsaved hero/)
        assert.match(result.payload.title, /Unsaved page title/)
        assert.equal((await editor.command({ action: "drafts", path: "/", lang: "en" }) as any).pending, 0)
        assert.equal(readFileSync(join(f.root, "content/pages.xml"), "utf8"), before)
        await assert.rejects(editor.command({ ...input, actor: "collaborator@example.com" }), /Only the owner/)
        await assert.rejects(editor.command({ ...input, blocks: [{ tag: "hero", attrs: { onclick: "alert(1)" }, text: "", children: [] }] }))
        await assert.rejects(editor.command({ ...input, blocks: [{ tag: "script", attrs: {}, text: "alert(1)", children: [] }] }), /Only hero/)
    } finally { f.cleanup() }
})
