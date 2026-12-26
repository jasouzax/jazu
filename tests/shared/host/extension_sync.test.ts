import { test } from "node:test"
import assert from "node:assert/strict"
import { resolve } from "node:path"
import { sync_extensions, type Extension_Api, type Loaded_Extension } from "../../../shared/host/extension_sync.ts"

function fake(initial: Loaded_Extension[] = [], failing: string[] = []) {
    const loaded = [...initial]
    const api: Extension_Api = {
        getAllExtensions: () => [...loaded],
        loadExtension: async folder => {
            if (failing.some(value => resolve(value) === folder)) throw new Error("bad manifest")
            const extension = { id: `id-${loaded.length + 1}`, path: folder }
            loaded.push(extension)
            return extension
        },
        removeExtension: id => { const at = loaded.findIndex(extension => extension.id === id); if (at < 0) throw new Error("not loaded"); loaded.splice(at, 1) },
    }
    return { api, loaded }
}

test("enabled extensions are loaded at boot", async () => {
    const { api, loaded } = fake()
    const result = await sync_extensions(api, ["/data/extensions/a", "/data/extensions/b"], () => assert.fail("no failure expected"))
    assert.deepEqual(result.loaded, [resolve("/data/extensions/a"), resolve("/data/extensions/b")])
    assert.equal(loaded.length, 2)
})

test("reopening a directory does not load an extension twice", async () => {
    const { api, loaded } = fake([{ id: "x", path: "/data/extensions/a" }])
    const result = await sync_extensions(api, ["/data/extensions/a/"], () => assert.fail("no failure expected"))
    assert.deepEqual(result.loaded, [])
    assert.equal(loaded.length, 1)
})

test("a disabled or removed extension is unloaded", async () => {
    const { api, loaded } = fake([{ id: "x", path: "/data/extensions/a" }, { id: "y", path: "/data/extensions/b" }])
    const result = await sync_extensions(api, ["/data/extensions/a"], () => assert.fail("no failure expected"))
    assert.deepEqual(result.unloaded, ["/data/extensions/b"])
    assert.deepEqual(loaded.map(extension => extension.id), ["x"])
})

test("a failed load is reported, and the others still load", async () => {
    const { api, loaded } = fake([], ["/data/extensions/broken"])
    const reports: string[] = []
    const result = await sync_extensions(api, ["/data/extensions/broken", "/data/extensions/good"], (folder, error) => reports.push(`${folder}: ${(error as Error).message}`))
    assert.deepEqual(result.failed, [resolve("/data/extensions/broken")])
    assert.deepEqual(result.loaded, [resolve("/data/extensions/good")])
    assert.deepEqual(reports, [`${resolve("/data/extensions/broken")}: bad manifest`])
    assert.equal(loaded.length, 1)
})

test("an overlapping disable waits for an in-flight load and unloads it", async () => {
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    const { api, loaded } = fake()
    const load = api.loadExtension
    api.loadExtension = async folder => { await held; return load(folder) }
    const first = sync_extensions(api, ["/extension"], () => assert.fail())
    const disabled = sync_extensions(api, [], () => assert.fail())
    release()
    await Promise.all([first, disabled])
    assert.deepEqual(loaded, [])
})
