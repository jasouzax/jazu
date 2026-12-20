import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"
import { snapshot_profile } from "../../../shared/host/profile_snapshot.ts"
import type { Cookie, CookiesSetDetails } from "electron"

test("profile snapshots inherit storage and cookies once, skipping locked databases and process locks", async () => {
    const root = await mkdtemp(join(tmpdir(), "jazu-profile-")), sourcePath = join(root, "source"), target = join(root, "child")
    try {
        await mkdir(join(sourcePath, "Network"), { recursive: true })
        await writeFile(join(sourcePath, "storage"), "parent")
        await writeFile(join(sourcePath, "LOCK"), "locked")
        await writeFile(join(sourcePath, "Network", "Cookies"), "locked-cookie-database")
        const copied: CookiesSetDetails[] = []
        const cookies = { async flushStore() {}, async get() { return [{ domain: "example.test", path: "/", name: "login", value: "parent", hostOnly: true, secure: true, httpOnly: true, session: false }] as Cookie[] }, async set(cookie: CookiesSetDetails) { copied.push(cookie) } }
        const source = { storagePath: sourcePath, flushStorageData() {}, cookies }
        await snapshot_profile(source, target, () => ({ ...source, storagePath: target }))
        assert.equal(await readFile(join(target, "storage"), "utf8"), "parent")
        await assert.rejects(readFile(join(target, "Network", "Cookies")), { code: "ENOENT" })
        await assert.rejects(readFile(join(target, "LOCK")), { code: "ENOENT" })
        assert.equal(copied[0].url, "https://example.test/")
        assert.equal(copied[0].domain, undefined)
        await writeFile(join(target, "storage"), "child")
        await snapshot_profile(source, target, () => { throw new Error("Should not seed twice") })
        assert.equal(await readFile(join(target, "storage"), "utf8"), "child")
        assert.equal(await readFile(join(sourcePath, "storage"), "utf8"), "parent")
        await assert.rejects(snapshot_profile(source, sourcePath, () => source))
    } finally {
        assert(resolve(root).startsWith(resolve(tmpdir()) + sep))
        await rm(root, { recursive: true, force: true })
    }
})
