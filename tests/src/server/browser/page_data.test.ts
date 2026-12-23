import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { change_browser_page, read_browser_page, type Access } from "../../../../src/server/browser/page_data.ts"
import { history_for, downloads_for, extensions_for } from "../../../../src/server/browser/records_hub.ts"

const dir = () => mkdtemp(path.join(tmpdir(), "jazu-pages-"))
const owner: Access = { policy: undefined, actor: { subject: "owner", owner: true, passkeys: 2, verified: true } }
const stranger: Access = { policy: undefined, actor: { subject: "someone", owner: false, passkeys: 2, verified: true } }
const guest: Access = { policy: { guest: true, guest_root: "/shared" }, actor: null }

test("history is read with its search, and only for viewers allowed to open the site", async () => {
    const user_data = await dir()
    await history_for(user_data).visit("https://example.com/news", "News", 1)
    await history_for(user_data).visit("https://other.org/", "Other", 2)
    const found = await read_browser_page("browser://history?q=example", user_data, owner)
    assert.ok(found.ok && found.page === "history")
    assert.deepEqual(found.ok && found.entries.map(entry => entry.url), ["https://example.com/news"])
    assert.deepEqual(await read_browser_page("browser://history", user_data, stranger), { ok: false, reason: "forbidden" })
    assert.deepEqual(await read_browser_page("browser://settings", user_data, owner), { ok: false, reason: "not_a_browser_page" })
})

test("a guest reads history and downloads, but cannot change them", async () => {
    const user_data = await dir()
    const entry = await history_for(user_data).visit("https://example.com/a", "A", 1)
    const read = await read_browser_page("browser://history", user_data, guest)
    assert.ok(read.ok)
    await assert.rejects(change_browser_page({ kind: "history_remove", id: entry!.id }, user_data, guest), /Not allowed/)
    assert.equal((await history_for(user_data).list()).length, 1)
})

test("the owner removes a history entry, clears history and forgets a download record", async () => {
    const user_data = await dir()
    const first = await history_for(user_data).visit("https://example.com/a", "A", 1)
    await history_for(user_data).visit("https://example.com/b", "B", 500_000)
    await change_browser_page({ kind: "history_remove", id: first!.id }, user_data, owner)
    assert.deepEqual((await history_for(user_data).list()).map(entry => entry.title), ["B"])
    await change_browser_page({ kind: "history_clear" }, user_data, owner)
    assert.deepEqual(await history_for(user_data).list(), [])
    await downloads_for(user_data).add({ path: "/d/a.txt", filename: "a.txt", url: "https://example.com/a.txt", mime_type: "text/plain", size: 1, state: "completed" }, 1)
    const downloads = await read_browser_page("browser://downloads", user_data, owner)
    assert.ok(downloads.ok && downloads.page === "downloads" && downloads.entries.length === 1)
    await change_browser_page({ kind: "download_remove", id: downloads.ok && downloads.page === "downloads" ? downloads.entries[0].id : "" }, user_data, owner)
    assert.deepEqual(await downloads_for(user_data).list(), [])
})

test("managing extensions needs control: the stranger and the guest are refused", async () => {
    const user_data = await dir()
    const folder = await mkdtemp(path.join(tmpdir(), "jazu-ext-src-"))
    const { writeFile } = await import("node:fs/promises")
    await writeFile(path.join(folder, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "R", version: "1" }))
    const record = await extensions_for(user_data).add_unpacked(folder)
    await assert.rejects(change_browser_page({ kind: "extension_enabled", id: record.id, enabled: false }, user_data, guest), /Not allowed/)
    await assert.rejects(change_browser_page({ kind: "extension_remove", id: record.id }, user_data, stranger), /Not allowed/)
    await change_browser_page({ kind: "extension_enabled", id: record.id, enabled: false }, user_data, owner)
    assert.equal((await extensions_for(user_data).list())[0].enabled, false)
})

test("a change to an extension tells the open windows of its directory; a read does not", async () => {
    const { on_extensions_changed } = await import("../../../../src/server/browser/records_hub.ts")
    const user_data = await dir()
    const folder = await mkdtemp(path.join(tmpdir(), "jazu-ext-src-"))
    const { writeFile } = await import("node:fs/promises")
    await writeFile(path.join(folder, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "N", version: "1" }))
    const record = await extensions_for(user_data).add_unpacked(folder)
    const told: string[] = []
    const off = on_extensions_changed(directory => told.push(directory))
    await read_browser_page("browser://extensions", user_data, owner)
    assert.deepEqual(told, [])
    await change_browser_page({ kind: "extension_enabled", id: record.id, enabled: false }, user_data, owner)
    off()
    assert.deepEqual(told, [path.resolve(user_data)])
})

test("the index of browser:/// lists the pages for a viewer who may view the site", async () => {
    const user_data = await dir()
    const index = await read_browser_page("browser:///", user_data, owner)
    assert.ok(index.ok && index.page === "index")
    assert.deepEqual(index.ok && index.page === "index" ? [...index.pages] : [], ["history", "downloads", "extensions"])
    assert.deepEqual(await read_browser_page("browser:///", user_data, stranger), { ok: false, reason: "forbidden" })
})
