/* Browser page mutations are validated before IPC crosses into native persistence. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { parse_browser_change } from "../../../shared/browser/data.ts"
import { parse_desktop_request } from "../../../shared/host/desktop.ts"

test("native browser requests reject malformed mutations and profile selectors", () => {
    assert.deepEqual(parse_browser_change({ kind: "history_clear", extra: true }), { kind: "history_clear" })
    assert.deepEqual(parse_desktop_request({ op: "browser_read", profile: "child", page: "history", query: "example" }), { op: "browser_read", profile: "child", parent_profile: undefined, page: "history", query: "example" })
    for (const change of [null, [], { kind: "extension_enabled", id: "x", enabled: 1 }, { kind: "extension_remove", id: "" }, { kind: "unknown", id: "x" }]) assert.equal(parse_browser_change(change), null)
    for (const value of [
        { op: "browser_read", profile: "../other", page: "history" },
        { op: "browser_read", page: "settings" },
        { op: "browser_read", page: "history", query: "a".repeat(201) },
        { op: "browser_install", parent_profile: "host-computer" },
        { op: "browser_change", change: { kind: "extension_enabled", id: "x" } },
    ]) assert.throws(() => parse_desktop_request(value))
})
