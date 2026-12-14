import { test } from "node:test"
import assert from "node:assert/strict"
import { retained_windows } from "../../../shared/desk/retention.ts"

test("only changed windows and their required split/merge ancestors survive navigation", () => {
    type Window = { parent: Window | null, sources?: Window[], changed?: boolean }
    const parent: Window = { parent: null }, child: Window = { parent, changed: true }, sibling: Window = { parent }, empty: Window = { parent: null }, source: Window = { parent: null }
    child.sources = [source]
    const windows = [parent, child, sibling, empty, source]
    assert.deepEqual([...retained_windows(windows, item => !!item.changed)], [child, parent, source])
    child.changed = false
    assert.equal(retained_windows(windows, item => !!item.changed).size, 0)
})
