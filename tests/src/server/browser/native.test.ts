/* The native adapter uses the same directory-scoped stores as automation and never duplicates its downloads. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { create_browser_records } from "../../../../src/server/browser/native.ts"

function session(storagePath: string) {
    const loaded = new Map<string, { id: string, path: string }>()
    return Object.assign(new EventEmitter(), { storagePath, extensions: {
        getAllExtensions: () => [...loaded.values()],
        loadExtension: async (path: string) => { if (path.endsWith("unsupported")) throw new Error("Unsupported API"); const item = { id: path, path }; loaded.set(path, item); return item },
        removeExtension: (id: string) => { loaded.delete(id) },
    } }) as unknown as Electron.Session
}

test("native visits and downloads are isolated by actual session storage and automation downloads are excluded", async () => {
    const directory = await mkdtemp(join(tmpdir(), "jazu-native-records-"))
    try {
        const records = create_browser_records(), profile = session(join(directory, "one")), other = session(join(directory, "two"))
        const contents = Object.assign(new EventEmitter(), { session: profile, isDestroyed: () => false, getURL: () => "https://example.com/", getTitle: () => "Native page" }) as unknown as Electron.WebContents
        await Promise.all([records.observe(contents), records.observe(contents)])
        contents.emit("did-navigate")
        const history = await records.read(profile, "history")
        assert(history.ok && history.page === "history" && history.entries.length === 1)
        const private_history = await records.read(other, "history")
        assert(private_history.ok && private_history.page === "history" && private_history.entries.length === 0)
        const item = Object.assign(new EventEmitter(), { getSavePath: () => "/downloads/file", getFilename: () => "file", getURL: () => "https://example.com/file", getMimeType: () => "text/plain", getReceivedBytes: () => 4 })
        profile.emit("will-download", {}, item, {})
        item.emit("done", {}, "completed")
        profile.emit("will-download", {}, item, contents)
        item.emit("done", {}, "completed")
        const downloads = await records.read(profile, "downloads")
        assert(downloads.ok && downloads.page === "downloads" && downloads.entries.length === 1)
        await records.clear(profile)
        const empty = await records.read(profile, "history")
        assert(empty.ok && empty.page === "history" && empty.entries.length === 0)
    } finally { await rm(directory, { recursive: true, force: true }) }
})

test("install, disable and removal update the live session; rejected installs leave no record", async () => {
    const directory = await mkdtemp(join(tmpdir(), "jazu-native-extensions-"))
    try {
        const records = create_browser_records(), profile = session(join(directory, "profile"))
        for (const name of ["supported", "unsupported"]) {
            await mkdir(join(directory, name))
            await writeFile(join(directory, name, "manifest.json"), JSON.stringify({ manifest_version: 3, name, version: "1.0" }))
        }
        await records.install(profile, join(directory, "supported"))
        assert.equal(profile.extensions.getAllExtensions().length, 1)
        const result = await records.read(profile, "extensions")
        assert(result.ok && result.page === "extensions")
        await records.change(profile, { kind: "extension_enabled", id: result.entries[0].id, enabled: false })
        assert.equal(profile.extensions.getAllExtensions().length, 0)
        await records.change(profile, { kind: "extension_enabled", id: result.entries[0].id, enabled: true })
        assert.equal(profile.extensions.getAllExtensions().length, 1)
        await records.change(profile, { kind: "extension_remove", id: result.entries[0].id })
        assert.equal(profile.extensions.getAllExtensions().length, 0)
        await assert.rejects(records.install(profile, join(directory, "unsupported")), /extensions could not/)
        const empty = await records.read(profile, "extensions")
        assert(empty.ok && empty.page === "extensions" && empty.entries.length === 0)
    } finally { await rm(directory, { recursive: true, force: true }) }
})
