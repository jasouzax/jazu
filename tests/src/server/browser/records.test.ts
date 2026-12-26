/* Concurrent updates must preserve all visits, and rejected changes must not poison the persistence queue. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, mkdir, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { History_Store } from "../../../../src/server/browser/history.ts"

test("overlapping visits survive together on disk and returned records cannot mutate the cache", async () => {
    const directory = await mkdtemp(join(tmpdir(), "jazu-concurrent-history-"))
    try {
        const store = new History_Store(directory)
        await Promise.all(Array.from({ length: 40 }, (_, index) => store.visit(`https://example.com/${index}`, String(index))))
        const entries = await store.list()
        assert.equal(entries.length, 40)
        assert.equal(new Set(entries.map(entry => entry.url)).size, 40)
        entries[0].title = "unsaved mutation"
        assert.notEqual((await store.list())[0].title, "unsaved mutation")
        assert.equal((await new History_Store(directory).list()).length, 40)
        await Promise.all([store.clear(), store.visit("https://example.com/after-clear", "After")])
        assert.deepEqual((await new History_Store(directory).list()).map(entry => entry.title), ["After"])
    } finally { await rm(directory, { recursive: true, force: true }) }
})

test("a failed write preserves confirmed records and subsequent changes can retry", async () => {
    const directory = await mkdtemp(join(tmpdir(), "jazu-history-retry-"))
    try {
        const store = new History_Store(directory)
        await store.visit("https://example.com/kept", "Kept")
        await mkdir(join(directory, "history.json.tmp"))
        await assert.rejects(store.visit("https://example.com/failed", "Failed"))
        assert.deepEqual((await store.list()).map(entry => entry.title), ["Kept"])
        await rm(join(directory, "history.json.tmp"), { recursive: true })
        await store.visit("https://example.com/retried", "Retried")
        assert.equal(JSON.parse(await readFile(join(directory, "history.json"), "utf8")).length, 2)
    } finally { await rm(directory, { recursive: true, force: true }) }
})
