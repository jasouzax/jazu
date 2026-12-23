import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { handle_page_request, records_directory } from "../../../../src/server/browser/page_api.ts"
import { history_for } from "../../../../src/server/browser/records_hub.ts"

const root = () => mkdtemp(path.join(tmpdir(), "jazu-api-"))

test("a computer name is a plain name; anything else is refused before a path is built", () => {
    assert.equal(records_directory("/state", "host-computer"), path.join("/state", "browser", "computers", "host-computer"))
    assert.throws(() => records_directory("/state", "../etc"), /Invalid computer name/)
    assert.throws(() => records_directory("/state", "a/b"), /Invalid computer name/)
    assert.throws(() => records_directory("/state", ".hidden"), /Invalid computer name/)
})

test("no level means nothing is read or changed; a read level reads but cannot change", async () => {
    const state = await root()
    await history_for(records_directory(state, "child")).visit("https://example.com/a", "A", 1)
    assert.deepEqual(await handle_page_request(state, { computer: "child", level: null, action: "read", page: "history" }), { ok: false, reason: "forbidden" })
    const read = await handle_page_request(state, { computer: "child", level: "read", action: "read", page: "history" })
    assert.ok("page" in read && read.page === "history" && read.entries.length === 1)
    const entry = read.ok && read.page === "history" ? read.entries[0] : undefined
    await assert.rejects(handle_page_request(state, { computer: "child", level: "read", action: "change", change: { kind: "history_remove", id: entry?.id ?? "" } }), /Not allowed/)
})

test("a write level changes history; only control changes extensions", async () => {
    const state = await root()
    const first = await history_for(records_directory(state, "child")).visit("https://example.com/a", "A", 1)
    await handle_page_request(state, { computer: "child", level: "write", action: "change", change: { kind: "history_remove", id: first!.id } })
    assert.deepEqual(await history_for(records_directory(state, "child")).list(), [])
    await assert.rejects(handle_page_request(state, { computer: "child", level: "write", action: "change", change: { kind: "extension_remove", id: "x" } }), /Not allowed/)
})

test("an index request needs only read, and an unknown page is not a browser page", async () => {
    const state = await root()
    const index = await handle_page_request(state, { computer: "child", level: "read", action: "read", page: "index" })
    assert.ok("page" in index && index.page === "index")
    assert.deepEqual(await handle_page_request(state, { computer: "child", level: "read", action: "read", page: "settings" }), { ok: false, reason: "not_a_browser_page" })
})
