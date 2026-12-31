/** Window projections are inert snapshots: no execution, no standalone windows on paper, and authored fallback stays intact. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { parse_xml } from "../../../shared/content/xml.ts"
import { render_paper } from "../../../shared/research/render.tsx"
import { to_html } from "../../../shared/vnode/vnode.tsx"
import { validate_roots } from "../../../shared/content/schema.ts"
import { new_diagnostics } from "../../../shared/diag.ts"
import { note_research, to_block } from "../../../shared/research/blocks.ts"
const xml = `<note id="lesson" name="Lesson"><research kind="note"><p>Tutorial</p><window id="source" type="text/x-python" mode="edit" head="false" data="print('published')"/><window id="output" split="1" mode="read"/><window id="scratch" data="DO NOT PRINT"/><code id="algorithm" window="source" name="Example"><line>Published fallback</line></code><fig id="result" window="output" name="Result"/></research></note>`

test("legacy note scenes normalize into the same Overview without modifying authored content", () => {
    const note = parse_xml('<note id="legacy" name="Legacy"><scene name="First" script="Words"><window data="First source"/><scene name="Second"><window data="Second source"/><window split="1"/></scene></scene></note>', "legacy.xml")[0]
    const before = JSON.stringify(to_block(note)), research = note_research(note)
    assert.equal(research.attrs.kind, "note")
    const windows = research.children.filter(node => node.tag === "window")
    assert.equal(windows.length, 3); assert.equal(windows[2].attrs.split, "2")
    assert(research.children.some(node => node.text === "Words"))
    assert.equal(JSON.stringify(to_block(note)), before)
})
test("free-form windows validate references, split ordering and header options", () => {
    const diag = new_diagnostics(); validate_roots(parse_xml(xml, "note.xml"), diag); assert.deepEqual(diag.errors, [])
    for (const invalid of [xml.replace('window="source"', 'window="missing"'), xml.replace('split="1"', 'split="3"'), xml.replace('head="false"', 'head="sometimes"'), xml.replace('kind="note"', 'kind="project"')]) {
        const diag = new_diagnostics(); validate_roots(parse_xml(invalid, "note.xml"), diag); assert(diag.errors.length)
    }
})

test("projects allow standalone root and section windows without changing their paper structure", () => {
    const root = parse_xml('<project id="demo" name="Demo" date="2026"><research><window id="root" data="ROOT ONLY"/><point name="Example"><window id="nested" data="SECTION ONLY"/><p>Printed body</p></point></research></project>', "project.xml")[0]
    const diag = new_diagnostics(); validate_roots([root], diag); assert.deepEqual(diag.errors, [])
    const html = to_html(render_paper({ id: "demo", name: "Demo", private: false, node: root.children[0] }, { lookup: () => undefined, label: key => key, print: true }))
    assert(html.includes("Printed body")); assert(!html.includes("ROOT ONLY")); assert(!html.includes("SECTION ONLY"))
})
test("printing uses live code and output snapshots and omits standalone windows", () => {
    const root = parse_xml(xml, "note.xml")[0].children[0]
    const source = { id: "lesson", name: "Lesson", private: false, node: root, authors: ["Jane Doe <jane@example.com>"] }
    const env = { lookup: () => undefined, label: (key: string) => key, print: true }
    const fallback = to_html(render_paper(source, env))
    assert(fallback.includes("Published fallback")); assert(!fallback.includes("DO NOT PRINT"))
    const html = to_html(render_paper(source, { ...env, snapshot: id => id === "source" ? { mime: "text/x-python", code: true, text: "if True:\n    print('unsaved')" } : id === "output" ? { mime: "text/plain", code: false, text: "unsaved" } : undefined }))
    assert(html.includes("print('unsaved')")); assert(html.includes("    print")); assert(html.includes('class="research_window_text">unsaved'))
    assert(!html.includes("Published fallback")); assert(!html.includes("DO NOT PRINT"))
    assert(html.includes("Jane Doe</span><span>jane@example.com"))
    assert.equal(root.children.find(node => node.attrs.id === "algorithm")!.children[0].text, "Published fallback")
})
