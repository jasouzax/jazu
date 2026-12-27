/** Project settings and deletion keep translations consistent, stay private until Publish and keep codebases. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { Editor } from "../../../../src/server/editor/index.ts"
import type { Editor_Command } from "../../../../shared/content/editor.ts"
import type { Project_Settings_State } from "../../../../shared/content/project_settings.ts"

const entries = `<page path="/" name="Home"><hero name="Home"/></page>

<!-- neighbours keep their bytes -->
<project id="demo" name="Demo" date="2026-01-02" lang="en"><research/></project>

<project id="demo" name="デモ" date="2026-01-02" lang="ja"><research/></project>
`
function fixture(ignore_content = false) {
    const root = mkdtempSync(join(tmpdir(), "jazu-project-settings-"))
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim()
    mkdirSync(join(root, "content"))
    writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} } }))
    const file = join(root, "content", "site.xml")
    writeFileSync(file, entries)
    writeFileSync(join(root, ".gitignore"), `.server/\n.cache/\n${ignore_content ? "/content/\n" : ""}`)
    git("init", "-b", "feat/cms-fixture"); git("config", "user.name", "CMS Test"); git("config", "user.email", "cms@example.invalid"); git("add", "."); git("commit", "-m", "fixture")
    const editor = new Editor(root, async () => {}, "dist")
    const base = { target: "project" as const, project: "demo", path: "/projects/demo", lang: "en" }
    const run = (input: Partial<Editor_Command> & Pick<Editor_Command, "action">) => editor.command({ ...base, ...input }) as Promise<any>
    const read = () => run({ action: "settings" }) as Promise<Project_Settings_State>
    const publish = (revision: string) => editor.command({ action: "publish", path: "/", lang: "en", revision }) as Promise<any>
    return { root, file, git, editor, run, read, publish, source: () => readFileSync(file, "utf8"), cleanup: () => rmSync(root, { recursive: true, force: true }) }
}
const value = { name: "Renamed", description: "About it", date: "2026-03-04", visibility: "private" as const, collaborators: ["A@Example.com", "a@example.com", "b@example.com"], authors: ["Jane Doe <jane@external.com>", "John <john@external.com>"] }

test("settings apply visibility to every language and stay private until Publish", async () => {
    const f = fixture()
    try {
        const before = await f.read()
        assert.deepEqual([before.name, before.visibility, before.collaborators, before.languages.sort()], ["Demo", "public", [], ["en", "ja"]])
        const saved = await f.run({ action: "edit", revision: before.revision, settings: value })
        assert.equal(f.source(), entries)
        const after = await f.read()
        assert.deepEqual([after.name, after.description, after.visibility, after.collaborators], ["Renamed", "About it", "private", ["a@example.com", "b@example.com"]])
        assert.deepEqual(after.authors, value.authors)
        await assert.rejects(f.run({ action: "edit", revision: before.revision, settings: value }), /changed/)
        assert.deepEqual(await f.run({ action: "edit", revision: after.revision, settings: { ...value, collaborators: after.collaborators } }), { unchanged: true })
        await f.publish(saved.revision)
        assert.equal(f.source().match(/private="true"/g)?.length, 2)
        assert.match(f.source(), /name="デモ"/)
        assert.equal(f.source().match(/Jane Doe &lt;jane@external.com&gt;/g)?.length, 2)
        assert.match(f.source(), /<!-- neighbours keep their bytes -->/)
    } finally { f.cleanup() }
})

test("invalid settings and foreign identities change nothing", async () => {
    const f = fixture()
    try {
        const { revision } = await f.read()
        await assert.rejects(f.run({ action: "edit", revision, settings: { ...value, collaborators: ["not-an-email"] } }), /email/)
        await assert.rejects(f.run({ action: "edit", revision, settings: { ...value, visibility: "hidden" as never } }), /visibility/)
        await assert.rejects(f.run({ action: "edit", revision, settings: { ...value, authors: ["Jane <invalid>"] } }), /Authors/)
        await assert.rejects(f.run({ action: "delete", revision: "stale" }), /changed/)
        await assert.rejects(f.run({ action: "settings", actor: "a@example.com" }), /Invalid owner project command/)
        await assert.rejects(f.run({ action: "settings", project: "missing" }), /no entry/)
        assert.equal(f.editor.drafts.summary(f.editor.drafts.read("local")).pending, 0)
    } finally { f.cleanup() }
})

test("deletion removes every language on Publish, without a commit when content is ignored", async () => {
    const f = fixture(true)
    try {
        const head = f.git("rev-parse", "HEAD")
        const saved = await f.run({ action: "delete", revision: (await f.read()).revision })
        assert.equal(f.source(), entries)
        await f.publish(saved.revision)
        assert.doesNotMatch(f.source(), /<project/)
        assert.match(f.source(), /<page path="\/"/)
        assert.equal(f.git("rev-parse", "HEAD"), head)
    } finally { f.cleanup() }
})

test("deleting an unpublished project drops its draft and keeps the codebase", async () => {
    const f = fixture()
    try {
        await f.run({ action: "create", project: "fresh", path: "/projects/fresh", name: "Fresh", info: "New" })
        const state = await f.run({ action: "settings", project: "fresh" })
        const result = await f.run({ action: "delete", project: "fresh", revision: state.revision })
        assert.equal(result.pending, 0)
        assert(!existsSync(join(f.root, "content/cms-project-fresh.xml")))
        assert(existsSync(join(f.root, ".server/cms/projects/fresh/README.md")))
    } finally { f.cleanup() }
})
