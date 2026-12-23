import { test } from "node:test"
import assert from "node:assert/strict"
import { enabled_extension_paths } from "../../../shared/host/extension_records.ts"

test("only enabled records give a folder to load", () => {
    const text = JSON.stringify([
        { id: "a", path: "/data/extensions/a", enabled: true },
        { id: "b", path: "/data/extensions/b", enabled: false },
    ])
    assert.deepEqual(enabled_extension_paths(text), ["/data/extensions/a"])
    assert.deepEqual(enabled_extension_paths("[]"), [])
})

test("a damaged records file is reported, not treated as empty", () => {
    assert.throws(() => enabled_extension_paths("{}"), /does not hold a list/)
    assert.throws(() => enabled_extension_paths(JSON.stringify([{ enabled: true }])), /without a path/)
    assert.throws(() => enabled_extension_paths("{not json"))
})
