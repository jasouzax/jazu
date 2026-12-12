import { test } from "node:test"
import assert from "node:assert/strict"
import { background_scroll_enabled } from "../../shared/background_scroll.ts"

test("background scroll ignores fixed desks and trivial overflow but follows long pages", () => {
    for (const range of [0, 1, 5, 79, 120]) assert.equal(background_scroll_enabled(range, 900, false), false)
    assert.equal(background_scroll_enabled(1000, 900, true), false)
    assert.equal(background_scroll_enabled(1000, 900, false), true)
    assert.equal(background_scroll_enabled(81, 400, false), true)
})
