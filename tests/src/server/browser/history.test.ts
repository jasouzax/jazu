import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { History_Store, is_web_url, max_history } from "../../../../src/server/browser/history.ts"
import { Download_Store, max_downloads } from "../../../../src/server/browser/downloads.ts"

const directory = () => mkdtemp(path.join(tmpdir(), "jazu-records-"))
const download = (name: string, state: "completed" | "cancelled" | "interrupted" = "completed") => ({ path: `/downloads/${name}`, filename: name, url: `https://example.com/${name}`, mime_type: "text/plain", size: 3, state })

test("history records web pages only, merges repeated visits and lists newest first", async () => {
    const store = new History_Store(await directory())
    assert.equal(await store.visit("browser://history"), null)
    assert.equal(await store.visit("file:///etc/passwd"), null)
    const first = await store.visit("https://example.com/a", "A", 1_000)
    assert.ok(first)
    const again = await store.visit("https://example.com/a", "", 30_000)
    assert.equal(again?.id, first.id)
    assert.equal(again?.title, "A")
    assert.equal(again?.visited, 30_000)
    await store.visit("https://example.com/b", "B", 200_000)
    assert.deepEqual((await store.list()).map(entry => entry.url), ["https://example.com/b", "https://example.com/a"])
    assert.equal((await store.list("  B ")).length, 1)
    assert.equal((await store.list("EXAMPLE.COM")).length, 2)
})

test("history survives a restart and forgets removed or cleared entries", async () => {
    const dir = await directory()
    const store = new History_Store(dir)
    const kept = await store.visit("https://example.com/keep", "Keep", 1)
    const gone = await store.visit("https://example.com/gone", "Gone", 500_000)
    await store.remove(gone!.id)
    const reopened = new History_Store(dir)
    assert.deepEqual((await reopened.list()).map(entry => entry.id), [kept!.id])
    await reopened.clear()
    assert.deepEqual(await new History_Store(dir).list(), [])
})

test("history keeps only the newest records within its limit", async () => {
    const dir = await directory()
    const store = new History_Store(dir, 2)
    for (const name of ["a", "b", "c"]) await store.visit(`https://example.com/${name}`, name, 1_000_000 * (name.charCodeAt(0) - 96))
    assert.deepEqual((await store.list()).map(entry => entry.title), ["c", "b"])
    const saved = JSON.parse(await readFile(path.join(dir, "history.json"), "utf8")) as unknown[]
    assert.equal(saved.length, 2)
    assert.equal(max_history, 5000)
    assert.equal(is_web_url("https://example.com"), true)
    assert.equal(is_web_url("javascript:alert(1)"), false)
})

test("a corrupt history file is reported, not replaced", async () => {
    const dir = await directory()
    await writeFile(path.join(dir, "history.json"), "{not json")
    await assert.rejects(new History_Store(dir).list())
    assert.equal(await readFile(path.join(dir, "history.json"), "utf8"), "{not json")
})

test("downloads are recorded newest first, limited, and survive a restart", async () => {
    const dir = await directory()
    const store = new Download_Store(dir, 2)
    const older = await store.add(download("a.txt"), 1)
    await store.add(download("b.txt", "cancelled"), 2)
    assert.deepEqual((await new Download_Store(dir).list()).map(entry => entry.filename), ["b.txt", "a.txt"])
    await store.remove(older.id)
    assert.deepEqual((await store.list()).map(entry => entry.state), ["cancelled"])
    await store.add(download("c.txt"), 3)
    assert.deepEqual((await store.list()).map(entry => entry.filename), ["c.txt", "b.txt"])
    assert.equal(max_downloads, 1000)
})

test("a download record with an unknown state is rejected", async () => {
    const dir = await directory()
    await writeFile(path.join(dir, "downloads.json"), JSON.stringify([{ id: "x", path: "p", filename: "f", url: "u", mime_type: "m", size: 1, state: "lost", finished: 1 }]))
    await assert.rejects(new Download_Store(dir).list())
})
