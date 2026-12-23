import { test } from "node:test"
import assert from "node:assert/strict"
import { fit_signature } from "../../../desk/window/autosite_fit.ts"

test("a new page with the same panel size gets a fit of its own", () => {
    const size = { width: 760, height: 430 }
    assert.notEqual(fit_signature(1, size), fit_signature(2, size))
    assert.equal(fit_signature(2, size), fit_signature(2, { ...size }))
})

test("a page without a usable size is named as default, per page", () => {
    assert.equal(fit_signature(3, null), "3:default")
    assert.notEqual(fit_signature(3, null), fit_signature(4, null))
})
