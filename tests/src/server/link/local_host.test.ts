import { test } from "node:test"
import assert from "node:assert/strict"
import { local_host } from "../../../../src/server/link/local_host.ts"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

test("host metadata and filesystem are available only in an explicitly hosted local runtime", async () => {
    assert.equal(local_host({}), undefined)
    const root = await mkdtemp(join(tmpdir(), "jazu-hosted-"))
    try {
        await writeFile(join(root, "example.txt"), "host bytes")
        const local = local_host({ JAZU_LOCAL_HOST: "1", JAZU_APP_ROOT: root })!
        const info = await local.info()
        assert.equal(info.views, false); assert.equal(info.home, "/")
        const result = await local.host.fs({ op: "list", path: "/" })
        assert(result.op === "list" && result.entries.some(entry => entry.name === "example.txt"))
    } finally { await rm(root, { recursive: true, force: true }) }
})
