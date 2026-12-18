import { test } from "node:test"
import assert from "node:assert/strict"
import { script_key, script_context } from "../../../shared/host/browser_context.ts"

test("script sessions carry their source and computer profile through restarts", () => {
    const source = "/C:/work/a space.auto.js", context = { computer: "child", parent_computer: "host-computer" }
    const key = script_key(source, context)
    assert(key.startsWith("/") && key.endsWith(".auto.js"))
    assert.deepEqual(script_context(key), { path: source, ...context })
    assert.equal(script_key(source, {}), source)
    assert.notEqual(key, script_key(source, { computer: "sibling" }))
    for (const key of ["/.jazu-computes/../_/x.auto.js", "/.jazu-computes/child/_/%00.auto.js", "/.jazu-computes/child/_/relative.auto.js"]) assert.throws(() => script_context(key))
})
