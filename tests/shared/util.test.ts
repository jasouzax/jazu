/* Script JSON preserves data through static HTML, serialized pages and DOM navigation. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { parseHTML } from "linkedom"
import { json_script_text } from "../../shared/util.ts"
import { jsx, raw_text, to_html, serialize, deserialize, to_dom } from "../../shared/vnode/vnode.tsx"

test("script JSON preserves HTML-sensitive text, glyphs and emoji without creating markup", () => {
    const data = { text: '</script><img src=x onerror="alert(1)">&lt; & >', glyphs: "\ue001\u{f0056}\u{100001}", emoji: "\u{1f600}" }
    const json = json_script_text(JSON.stringify(data))
    assert(!/[<>&]/.test(json))
    assert(!/[\ue000-\uf8ff\u{f0000}-\u{10ffff}]/u.test(json))
    assert.deepEqual(JSON.parse(json), data)
    const tree = jsx("script", { type: "application/json" }, raw_text(json))
    const html = to_html(tree), restored = deserialize(serialize(tree))
    assert.equal(to_html(restored), html)
    const { document } = parseHTML(`<main>${html}</main>`)
    assert.equal(document.querySelectorAll("script").length, 1)
    assert.equal(document.querySelector("img"), null)
    assert.deepEqual(JSON.parse(document.querySelector("script")!.textContent!), data)
    assert.deepEqual(JSON.parse(to_dom(restored, document as unknown as Document).textContent!), data)
})
