import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { downloads_for, history_for } from "../../../../src/server/browser/records_hub.ts"

test("one store per directory, whichever spelling of the path is used", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "jazu-hub-"))
    assert.equal(history_for(dir), history_for(path.join(dir, ".", "")))
    assert.equal(downloads_for(dir), downloads_for(dir))
    const other = await mkdtemp(path.join(tmpdir(), "jazu-hub-"))
    assert.notEqual(history_for(dir), history_for(other))
})

test("a visit from one spelling of the directory is visible through the other", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "jazu-hub-"))
    await history_for(dir).visit("https://example.com/shared", "Shared", 1)
    const relative = path.relative(process.cwd(), dir)
    assert.equal((await history_for(relative).list()).length, 1)
    assert.equal(JSON.parse(await readFile(path.join(dir, "history.json"), "utf8")).length, 1)
})

test("extensions are kept per directory as well", async () => {
    const { extensions_for } = await import("../../../../src/server/browser/records_hub.ts")
    const dir = await mkdtemp(path.join(tmpdir(), "jazu-hub-"))
    assert.equal(extensions_for(dir), extensions_for(path.join(dir, ".")))
    assert.notEqual(extensions_for(dir), extensions_for(await mkdtemp(path.join(tmpdir(), "jazu-hub-"))))
})
