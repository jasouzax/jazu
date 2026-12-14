import { test } from "node:test"
import assert from "node:assert/strict"
import { promises as fs, mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { read_local_history } from "../../../../desk/menu/version/local_history.ts"
import { history_tree } from "../../../../desk/menu/version/model.ts"

test("local history reads loose and packed no-ff commits through a read-only filesystem", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-local-history-"))
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim()
    const denied = () => { throw new Error("history must never write") }
    const client = { promises: { ...fs, writeFile: denied, unlink: denied, mkdir: denied, rmdir: denied } }
    try {
        git("init", "--initial-branch=main"); git("config", "user.name", "Local author"); git("config", "user.email", "local@example.invalid")
        writeFileSync(join(root, "base"), "base"); git("add", "."); git("commit", "-m", "Initial")
        git("checkout", "-b", "feature"); writeFileSync(join(root, "feature"), "feature"); git("add", "."); git("commit", "-m", "Feature change")
        git("checkout", "main"); git("merge", "--no-ff", "feature", "-m", "Merge feature")
        const loose = await read_local_history(client, root)
        assert.equal(loose[0].subject, "Merge feature")
        assert.deepEqual(loose[0].author, { name: "Local author", email: "local@example.invalid" })
        assert.equal(history_tree(loose)[0].children[0].commit.subject, "Feature change")
        git("gc", "--prune=now")
        assert.deepEqual(await read_local_history(client, root), loose)
        assert.equal(git("status", "--porcelain"), "")
    } finally { rmSync(root, { recursive: true, force: true }) }
})
