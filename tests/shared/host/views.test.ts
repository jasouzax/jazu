import { test } from "node:test"
import assert from "node:assert/strict"
import { parse_view_request } from "../../../shared/host/views.ts"

test("embedded DevTools requires a distinct bounded parent view ID", () => {
    assert.deepEqual(parse_view_request({ type: "view", op: "devtools", id: 2, target: 1 }), { type: "view", op: "devtools", id: 2, target: 1 })
    for (const target of [0, -1, 2, 1.5, 1_000_000_001, "1", null, undefined]) assert.equal(parse_view_request({ type: "view", op: "devtools", id: 2, target }), null)
})

test("interaction replies require a native token, a known action and bounded absolute picker paths", () => {
    assert.deepEqual(parse_view_request({ type: "view", op: "pick", id: 1, token: 7, paths: ["/C:/docs/file.txt"] }), { type: "view", op: "pick", id: 1, token: 7, paths: ["/C:/docs/file.txt"] })
    for (const request of [
        { op: "pick", token: 7, paths: ["relative.txt"] }, { op: "pick", token: 7, paths: ["/a\0b"] },
        { op: "pick", token: 7, paths: Array(129).fill("/a") }, { op: "dialog", token: 7, accept: "yes" },
        { op: "context", token: 7, action: "execute" }, { op: "context", token: 0, action: "copy" },
    ]) assert.equal(parse_view_request({ type: "view", id: 1, ...request }), null)
})

test("view requests are validated field by field", () => {
    assert.deepEqual(parse_view_request({ type: "view", op: "open", id: 1, url: "https://a.test" }), { type: "view", op: "open", id: 1, url: "https://a.test" })
    assert.deepEqual(parse_view_request({ type: "view", op: "bounds", id: 2, x: 10.5, y: 0, width: 300, height: 200 }), { type: "view", op: "bounds", id: 2, x: 10.5, y: 0, width: 300, height: 200 })
    for (const op of ["show", "hide", "back", "forward", "reload", "stop", "close", "focus"]) assert.deepEqual(parse_view_request({ type: "view", op, id: 3, extra: 1 }), { type: "view", op, id: 3 })
    for (const bad of [null, "x", {}, { type: "view" }, { type: "view", op: "open", id: 0, url: "x" }, { type: "view", op: "open", id: 1.5, url: "x" }, { type: "view", op: "open", id: 1 }, { type: "view", op: "open", id: 1, url: "" },
        { type: "view", op: "open", id: 1, url: "x".repeat(9000) }, { type: "view", op: "bounds", id: 1, x: NaN, y: 0, width: 1, height: 1 }, { type: "view", op: "bounds", id: 1, x: 0, y: 0, width: -1, height: 1 },
        { type: "view", op: "bounds", id: 1, x: 1e9, y: 0, width: 1, height: 1 }, { type: "view", op: "eval", id: 1 }, { type: "agent", op: "open" }]) assert.equal(parse_view_request(bad), null, JSON.stringify(bad))
})

test("a profile names one computer's browser data and nothing else", () => {
    const fork = { type: "view", op: "open", id: 1, url: "https://a.test", profile: "child", parent_profile: "host-computer" }
    assert.deepEqual(parse_view_request(fork), fork)
    for (const parent_profile of ["../escape", "child", 12, null]) assert.equal(parse_view_request({ ...fork, parent_profile }), null)
    assert.deepEqual(parse_view_request({ type: "view", op: "open", id: 1, url: "https://a.test", profile: "work-1" }), { type: "view", op: "open", id: 1, url: "https://a.test", profile: "work-1" })
    assert.deepEqual(parse_view_request({ type: "view", op: "forget", profile: "abc_12" }), { type: "view", op: "forget", profile: "abc_12" })
    for (const profile of ["", "Upper", "../x", "a b", "-x", "x".repeat(65), 5, null]) {
        assert.equal(parse_view_request({ type: "view", op: "open", id: 1, url: "https://a.test", profile }), null, String(profile))
        assert.equal(parse_view_request({ type: "view", op: "forget", profile }), null, String(profile))
    }
    assert.equal(parse_view_request({ type: "view", op: "forget" }), null)
})
