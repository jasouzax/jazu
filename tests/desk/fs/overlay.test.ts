import { test } from "node:test"
import assert from "node:assert/strict"
import { overlay_directory } from "../../../desk/fs/overlay.ts"
import { memory_directory } from "../../../desk/fs/memory.ts"
import type { dir_handle } from "../../../desk/fs/opfs.ts"

async function write(dir: dir_handle, name: string, text: string) {
    const file = await dir.getFileHandle(name, { create: true }), writer = await file.createWritable!()
    await writer.write(text); await writer.close()
}
const read = async (dir: dir_handle, name: string) => (await (await dir.getFileHandle(name)).getFile()).text()

test("persistent child overlays isolate edits, deletions, nested children and directory recreation", async () => {
    const parent = memory_directory("parent"), upper = memory_directory("upper"), meta = memory_directory("meta")
    await write(parent, "inherited", "original")
    const folder = await parent.getDirectoryHandle("folder", { create: true }); await write(folder, "old", "old")
    let child = await overlay_directory("child", async () => parent, upper, meta)
    assert.equal(await read(child, "inherited"), "original")
    await write(child, "inherited", "child")
    await write(child, "new", "new")
    assert.equal(await read(parent, "inherited"), "original")
    await assert.rejects(parent.getFileHandle("new"), { name: "NotFoundError" })
    await child.removeEntry("folder", { recursive: true })
    child = await overlay_directory("child", async () => parent, upper, meta)
    assert.equal(await read(child, "inherited"), "child")
    await assert.rejects(child.getDirectoryHandle("folder"), { name: "NotFoundError" })
    assert.equal(await read(folder, "old"), "old")
    const recreated = await child.getDirectoryHandle("folder", { create: true })
    const entries = []; for await (const entry of recreated.values()) entries.push(entry)
    assert.deepEqual(entries, [])
    const grandchild = await overlay_directory("grandchild", async () => child, memory_directory("u"), memory_directory("m"))
    await write(grandchild, "inherited", "grandchild")
    assert.equal(await read(child, "inherited"), "child")
    await child.removeEntry("inherited")
    await assert.rejects(child.getFileHandle("inherited"), { name: "NotFoundError" })
    assert.equal(await read(parent, "inherited"), "original")
})

test("overlay rejects invalid names and keeps the parent unchanged on aborted writes", async () => {
    const parent = memory_directory("parent"); await write(parent, "file", "base")
    const child = await overlay_directory("child", async () => parent, memory_directory("u"), memory_directory("m"))
    await assert.rejects(child.getFileHandle("../file", { create: true }), { name: "TypeError" })
    const file = await child.getFileHandle("file"), writer = await file.createWritable!({ keepExistingData: true })
    await writer.write("unsaved")
    assert.equal(await read(parent, "file"), "base")
})
