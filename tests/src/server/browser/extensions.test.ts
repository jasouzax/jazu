import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { Extension_Store, read_manifest } from "../../../../src/server/browser/extensions.ts"

async function folder(manifest: unknown, name = "ext"): Promise<string> {
    const dir = path.join(await mkdtemp(path.join(tmpdir(), "jazu-ext-")), name)
    await mkdir(dir)
    await writeFile(path.join(dir, "manifest.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest))
    return dir
}
const good = { manifest_version: 3, name: "Reader", version: "1.2.0" }

test("only Manifest V3 folders with a name and version are accepted", async () => {
    assert.deepEqual(await read_manifest(await folder(good)), { name: "Reader", version: "1.2.0", manifest_version: 3 })
    await assert.rejects(read_manifest(await folder({ ...good, manifest_version: 2 })), /Only Manifest V3/)
    await assert.rejects(read_manifest(await folder({ ...good, name: "  " })), /needs a name/)
    await assert.rejects(read_manifest(await folder({ ...good, version: undefined })), /needs a version/)
    await assert.rejects(read_manifest(await folder("{not json")))
    await assert.rejects(read_manifest(await mkdtemp(path.join(tmpdir(), "jazu-empty-"))), /No manifest.json/)
})

test("an installed extension is listed and loaded again at every boot", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "jazu-store-"))
    const ext = await folder(good)
    const store = new Extension_Store(dir)
    const record = await store.add_unpacked(ext, 5)
    assert.equal(record.enabled, true)
    assert.equal(record.installed, 5)
    assert.deepEqual(await new Extension_Store(dir).enabled_paths(), [path.resolve(ext)])
})

test("disabled extensions are not loaded, and the choice survives a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "jazu-store-"))
    const store = new Extension_Store(dir)
    const record = await store.add_unpacked(await folder(good))
    await store.set_enabled(record.id, false)
    assert.deepEqual(await new Extension_Store(dir).enabled_paths(), [])
    assert.equal((await new Extension_Store(dir).list())[0].enabled, false)
    await assert.rejects(store.set_enabled("missing", true), /not found/)
})

test("removing forgets the record and leaves the folder alone", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "jazu-store-"))
    const ext = await folder(good)
    const store = new Extension_Store(dir)
    const record = await store.add_unpacked(ext)
    await store.remove(record.id)
    assert.deepEqual(await store.list(), [])
    assert.ok((await stat(path.join(ext, "manifest.json"))).isFile())
    await assert.rejects(store.remove(record.id), /not found/)
})

test("the same folder cannot be installed twice, and directories do not share extensions", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "jazu-store-"))
    const other = await mkdtemp(path.join(tmpdir(), "jazu-store-"))
    const ext = await folder(good)
    const store = new Extension_Store(dir)
    await store.add_unpacked(ext)
    await assert.rejects(store.add_unpacked(ext), /already installed/)
    assert.deepEqual(await new Extension_Store(other).list(), [])
})
