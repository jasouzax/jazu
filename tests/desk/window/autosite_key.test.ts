import { test } from "node:test"
import assert from "node:assert/strict"
import { new_window_key, window_site_key } from "../../../desk/window/autosite_key.ts"

test("two windows on the same URL get different browser keys", () => {
    const first = window_site_key(new_window_key())
    const second = window_site_key(new_window_key())
    assert.notEqual(first, second)
    assert.match(first, /^[A-Za-z0-9]{24}$/)
})

test("a window of a child computer keeps its profile in the key", () => {
    assert.equal(window_site_key("abc", "child"), "child.abc")
    assert.equal(window_site_key("abc"), "abc")
})
