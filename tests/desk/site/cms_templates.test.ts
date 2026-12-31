import { test } from "node:test"
import assert from "node:assert/strict"
import { new_entry, translate_entry } from "../../../desk/site/cms_templates.ts"

test("new entries get a free address and a starter file", () => {
    const { block, starters } = new_entry("note", "Héllo, World!", "en", "2026-12-23", ["id"], new Set(["hello-world"]))
    assert.equal(block.attrs.id, "hello-world-2")
    assert.equal(starters.length, 0)
    assert.deepEqual(block.children, [{ tag: "research", attrs: { kind: "note" }, text: "", children: [] }])
    assert.equal(new_entry("project", "Example", "en", "2026-12-23", ["id"], new Set()).starters[0].file, "content/cms/example/index.md")
    assert.equal(new_entry("page", "日本語", "ja", "2026-12-23", [], new Set()).block.attrs.path, "/page-2026-12-23")
})
test("a translation keeps links valid and copies Markdown", () => {
    const source = { tag: "page", attrs: { path: "/a.b", lang: "en", image: "pic.png" }, text: "", children: [{ tag: "window", attrs: { path: "x/index.md" }, text: "", children: [] }] }
    const { block, starters } = translate_entry(source, "content/notes/x.xml", "ja")
    assert.equal(block.attrs.path, "/a.b")
    assert.equal(block.attrs.image, "/notes/pic.png")
    assert.equal(block.children[0].attrs.path, "/notes/x/index.ja.md")
    assert.deepEqual(starters, [{ file: "content/notes/x/index.ja.md", from: "content/notes/x/index.md" }])
    assert.equal(source.children[0].attrs.path, "x/index.md")
})
