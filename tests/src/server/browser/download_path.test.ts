/* Downloads keep existing files and concurrent destinations intact, with portable native filenames. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, basename } from "node:path"
import { download_path } from "../../../../src/server/browser/downloads.ts"

test("download naming reserves distinct paths and sanitizes unsafe native names", async () => {
    const directory = await mkdtemp(join(tmpdir(), "jazu-download-path-")), pending = new Set<string>()
    try {
        await writeFile(join(directory, "file.txt"), "existing")
        assert.equal(basename(download_path(directory, "file.txt", pending)), "file (1).txt")
        assert.equal(basename(download_path(directory, "file.txt", pending)), "file (2).txt")
        if (process.platform === "win32") assert.equal(basename(download_path(directory, "FILE.txt", pending)), "FILE (3).txt")
        assert.equal(basename(download_path(directory, "CON.txt", pending)), "_CON.txt")
        assert(!/[<>:"|?*]/.test(basename(download_path(directory, "a?b.txt", pending))))
    } finally { await rm(directory, { recursive: true, force: true }) }
})
