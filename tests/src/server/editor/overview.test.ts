/** Notes and projects share author grants and draft transactions without sharing document structure. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { execFileSync } from "node:child_process"
import { Editor } from "../../../../src/server/editor/index.ts"
import type { Editor_Command, Editor_Research } from "../../../../shared/content/editor.ts"

function fixture(t: { after(fn: () => void): void }) {
    const root = mkdtempSync(join(tmpdir(), "jazu-overview-")), file = join(root, "content/site.xml")
    t.after(() => rmSync(root, { recursive: true, force: true }))
    mkdirSync(join(root, "content"))
    writeFileSync(join(root, "config.json"), JSON.stringify({ base_url: "https://example.com", owner: { email: "admin@example.com", name: "Administrator" }, languages: { en: {}, ja: {} } }))
    writeFileSync(file, '<page path="/" name="Home"/><note id="lesson" name="Lesson" lang="en"><research kind="note"><p>Original</p></research></note><note id="lesson" name="レッスン" lang="ja"><research kind="note"><p>元の文章</p></research></note><project id="demo" name="Demo" date="2026"><research><abstract><p>Abstract</p></abstract><point name="Introduction"><p>Body</p></point></research></project>')
    writeFileSync(join(root, ".gitignore"), ".server/\n.cache/\n")
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { windowsHide: true, stdio: "pipe" })
    git("init", "-b", "fixture"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.invalid"); git("add", "."); git("commit", "-m", "fixture")
    const editor = new Editor(root, async () => {})
    const base = { target: "research" as const, kind: "note" as const, project: "lesson", lang: "en", path: "/notes/lesson" }
    const run = (input: Partial<Editor_Command> & { action: Editor_Command["action"] }) => editor.command({ ...base, ...input }) as Promise<any>
    const publish = async (actor?: string, account = false) => { const command = { path: "/", lang: "en", ...(actor ? { actor, viewer: { email: actor, account } } : {}) }; const status = await editor.command({ ...command, action: "drafts" }) as any; return editor.command({ ...command, action: "publish", revision: status.revision }) }
    return { editor, run, publish, file }
}
test("note roots accept free-form blocks while project abstracts and sections retain their contract", async t => {
    const { run, file } = fixture(t), original = readFileSync(file, "utf8")
    const note = await run({ action: "read" }) as Editor_Research
    assert.equal(note.kind, "note"); assert.equal(note.members?.[0].email, "admin@example.com")
    await run({ action: "edit", revision: note.revision, blocks: [{ tag: "p", attrs: {}, text: "Changed", children: [] }] })
    assert.equal(readFileSync(file, "utf8"), original)
    assert.equal((await run({ action: "read" })).blocks[0].text, "Changed")
    const fresh = await run({ action: "read" })
    await assert.rejects(run({ action: "edit", revision: fresh.revision, blocks: [{ tag: "abstract", attrs: {}, text: "", children: [] }] }), /not allowed/)
    const project = await run({ action: "read", kind: "project", project: "demo" })
    assert.deepEqual(project.blocks.map((block: any) => block.tag), ["abstract", "point"])
})

test("nested notes inherit the collection language in editor reads and saves", async t => {
    const { run, file } = fixture(t)
    writeFileSync(file, readFileSync(file, "utf8") + '<note id="course" name="講座" lang="ja"><note id="chapter" name="章"><research kind="note"><p>日本語</p></research></note></note>')
    const note = await run({ action: "read", project: "course/chapter", lang: "ja" })
    assert.equal(note.blocks[0].text, "日本語")
    await assert.rejects(run({ action: "read", project: "course/chapter", lang: "en" }), /not available/)
    await run({ action: "edit", project: "course/chapter", lang: "ja", revision: note.revision, blocks: [{ tag: "p", attrs: {}, text: "編集", children: [] }] })
    assert.equal((await run({ action: "read", project: "course/chapter", lang: "ja" })).blocks[0].text, "編集")
})

test("creating notes uses authored note roots and nests children without writing generic pages", async t => {
    const { editor, run, file } = fixture(t), original = readFileSync(file, "utf8")
    const create = (path: string, name: string, lang = "en") => editor.command({ action: "create", kind: "note", path, name, info: "A note", lang })
    await create("/notes/course", "Course")
    await create("/notes/course/chapter", "Chapter")
    assert.equal(readFileSync(file, "utf8"), original, "creation remains a private draft")
    const parent = await run({ action: "read", project: "course" }), child = await run({ action: "read", project: "course/chapter" })
    assert.equal(parent.kind, "note"); assert.deepEqual(parent.blocks, [])
    assert.equal(child.name, "Chapter"); assert.deepEqual(child.blocks, [])
    await assert.rejects(create("/notes/course/chapter", "Duplicate"), /already exists/)
    await assert.rejects(create("/notes/missing/child", "Missing parent"), /parent note/)
    await assert.rejects(editor.command({ action: "create", path: "/notes/general-page", lang: "en", name: "Wrong kind", info: "" }), /note creation/)
    await assert.rejects(editor.command({ action: "create", kind: "note", path: "/notes/forbidden", lang: "en", actor: "guest@example.com", name: "Forbidden", info: "" }), /Invalid note/)
})

test("note reads keep authored source paths and provide published window locations", async t => {
    const { run, file } = fixture(t)
    writeFileSync(join(dirname(file), "example.py"), 'print("Source file")')
    const current = await run({ action: "read" })
    await run({ action: "edit", revision: current.revision, blocks: [{ tag: "window", attrs: { id: "source", path: "example.py", type: "text/x-python", mode: "edit" }, text: "", children: [] }] })
    const draft = await run({ action: "read" })
    assert.equal(draft.blocks[0].attrs.path, "example.py")
    assert.match(draft.resource_paths["example.py"], /\/srv\/notes\/lesson\/example\.py$/)
})

test("saving source and output snapshots preserves newlines and execution policy", async t => {
    const { run } = fixture(t), note = await run({ action: "read" })
    const attrs = { id: "source", type: "text/x-python", mode: "edit", data: "for i in range(2):\n    print(i)\n", output: "0\n1\n", autorun: "manual" }
    await run({ action: "edit", revision: note.revision, blocks: [{ tag: "window", attrs, text: "", children: [] }] })
    assert.deepEqual((await run({ action: "read" })).blocks[0].attrs, attrs)
})
test("author chips grant read or write, preserve the admin and apply across translations", async t => {
    const { run, publish } = fixture(t), note = await run({ action: "read" })
    const members = [...note.members, { email: "reader@outside.com", write: false }, { email: "writer@outside.com", write: true }]
    await run({ action: "members", revision: note.revision, members, people: [{ email: "reader@outside.com", name: "Reader Name" }] })
    await publish()
    const translated = await run({ action: "read", lang: "ja" })
    assert.equal(translated.members[1].name, "Reader Name")
    assert.equal((await run({ action: "read", actor: "reader@outside.com" })).editable, false)
    assert.equal((await run({ action: "read", actor: "writer@outside.com" })).editable, true)
    await assert.rejects(run({ action: "edit", actor: "reader@outside.com", revision: translated.revision, blocks: [] }), /access/)
    const current = await run({ action: "read" })
    for (const invalid of [current.members.slice(1), [{ ...current.members[0], write: false }, ...current.members.slice(1)]]) await assert.rejects(run({ action: "members", revision: current.revision, members: invalid }), /administrator/)
    await assert.rejects(run({ action: "members", revision: current.revision, members: current.members, actor: "writer@outside.com" }), /administrator/)
})
test("revoked writers cannot edit or publish stale drafts and read-only membership never publishes", async t => {
    const { run, publish } = fixture(t)
    let current = await run({ action: "read" })
    await run({ action: "members", revision: current.revision, members: [...current.members, { email: "writer@outside.com", write: true }] }); await publish()
    const writer = await run({ action: "read", actor: "writer@outside.com" })
    await run({ action: "edit", actor: "writer@outside.com", revision: writer.revision, blocks: [{ tag: "p", attrs: {}, text: "Private draft", children: [] }] })
    current = await run({ action: "read" })
    await run({ action: "members", revision: current.revision, members: current.members.map((member: any) => ({ ...member, write: !!member.admin })) }); await publish()
    await assert.rejects(run({ action: "edit", actor: "writer@outside.com", revision: writer.revision, blocks: [] }), /access/)
    await assert.rejects(publish("writer@outside.com"), /authorized/)
})
test("local usernames use their public localhost address and account provider proof", async t => {
    const { run, publish } = fixture(t)
    const note = await run({ action: "read", administrator: { email: "jason@localhost", name: "Jason" } })
    assert.equal(note.members[0].email, "jason@jasouza.localhost")
    await run({ action: "members", administrator: { email: "jason@localhost", name: "Jason" }, revision: note.revision, members: [...note.members, { email: "reader@jasouza.localhost", write: false }] }); await publish()
    assert.equal((await run({ action: "read", actor: "reader@localhost", viewer: { email: "reader@localhost", account: true } })).editable, false)
    assert.equal((await run({ action: "read", actor: "reader@localhost", viewer: { email: "reader@localhost", account: false } })).editable, false)
})
