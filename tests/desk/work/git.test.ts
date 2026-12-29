import { test } from "node:test"
import assert from "node:assert/strict"
import { promises as files } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { create_git_program } from "../../../desk/work/git.ts"
import { git_filesystem } from "../../../desk/fs/git.ts"
import type { fs_api, proc_api } from "../../../desk/kernel/types.ts"
test("local Git creates real commits, detects same-size edits and rejects unsupported commands and writes", async () => {
    const git_program = create_git_program(() => import("isomorphic-git"))
    const root = await files.mkdtemp(join(tmpdir(), "jazu-git-port-")), native = (path: string) => join(root, path)
    const fs: fs_api = {
        stat: async path => { try { const stat = await files.stat(native(path)); return { kind: stat.isDirectory() ? "dir" : "file", size: stat.size, writable: true } } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error } },
        list: async path => (await files.readdir(native(path), { withFileTypes: true })).map(entry => ({ name: entry.name, kind: entry.isDirectory() ? "dir" : "file" })),
        read: path => files.readFile(native(path), "utf8"), write: async (path, data) => { await files.writeFile(native(path), data) },
        read_bytes: path => files.readFile(native(path)), write_bytes: async (path, data) => { await files.writeFile(native(path), data) },
        mkdir: async path => { await files.mkdir(native(path)) }, remove: async path => { await files.rm(native(path), { recursive: true }) }, rename: (from, to) => files.rename(native(from), native(to)),
    }
    let out = "", err = ""
    const run = async (...args: string[]) => {
        out = err = ""
        return git_program({ argv: ["git", ...args], cwd: "/repo", fs, env: {}, signal: new AbortController().signal, stdout: { write: value => { out += value } }, stderr: { write: value => { err += value } } } as proc_api)
    }
    try {
        await fs.mkdir("/repo")
        assert.equal(await run("init"), 0, err)
        await fs.write("/repo/hello.txt", "hello")
        assert.equal(await run("add", "."), 0, err)
        assert.equal(await run("commit", "-m", "Missing identity"), 1)
        await run("config", "user.name", "Test author"); await run("config", "user.email", "test@example.invalid")
        assert.equal(await run("commit", "-m", "Initial"), 0, err)
        assert.match(out.trim(), /^[a-f0-9]{40}$/)
        assert.equal(await run("log"), 0, err); assert.match(out, /Initial/)
        assert.equal(execFileSync("git", ["-C", native("/repo"), "log", "-1", "--format=%s"], { encoding: "utf8", windowsHide: true }).trim(), "Initial")
        await fs.write("/repo/hello.txt", "world")
        assert.equal(await run("status"), 0, err); assert.match(out, /hello.txt/)
        assert.equal(await run("clone", "https://example.invalid/repo"), 1); assert.match(err, /Unsupported/)
        const readonly = git_filesystem(fs, "/repo/.git").promises!
        await assert.rejects(readonly.writeFile!("/repo/.git/config", "bad"), /EROFS/)
        await assert.rejects(readonly.readFile("/repo/hello.txt"), /EACCES/)
        await assert.rejects(readonly.readFile("/repo/.git/missing"), error => (error as NodeJS.ErrnoException).code === "ENOENT")
        const controller = new AbortController(), cancellable = git_filesystem(fs, "/", true, controller.signal).promises
        controller.abort()
        await assert.rejects(cancellable.writeFile("/repo/hello.txt", "changed after cancellation"), /abort/i)
        assert.equal(await fs.read("/repo/hello.txt"), "world")
    } finally { await files.rm(root, { recursive: true, force: true }) }
})
