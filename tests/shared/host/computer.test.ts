import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { create_host_fs, find_drives, windows_native, windows_virtual } from "../../../shared/host/computer.ts"
import type { Fs_Request } from "../../../shared/protocol/wire.ts"

test("Windows virtual paths map to drive paths and back", () => {
    assert.equal(windows_native("/"), null)
    assert.equal(windows_native("/c:"), "C:\\")
    assert.equal(windows_native("/D:/Games/save.dat"), "D:\\Games\\save.dat")
    assert.equal(windows_virtual("D:\\Games\\save.dat"), "/D:/Games/save.dat")
    assert.equal(windows_virtual("c:\\"), "/C:")
    for (const bad of ["C:/x", "/x", "/C:/../D:", "/C:/a\\b", "/C:/a:stream", "/C:/CON", "/C:/dir/nul.txt", "/C:/a*b", "/C:/x\0"]) assert.throws(() => windows_native(bad), { code: "EINVAL" }, bad)
})

test("drives are the children of the Windows computer and the root is read-only", async () => {
    const calls: Fs_Request[] = []
    const host = create_host_fs({ kind: "computer" }, { drives: async () => [{ name: "C:", path: "C:\\" }, { name: "D:", path: "D:\\" }], run: async (_root, request) => { calls.push(request); return { op: "mkdir" } } })
    const list = await host.fs({ op: "list", path: "/" })
    assert.deepEqual(list.op === "list" && list.entries.map(entry => [entry.name, entry.kind]), [["C:", "dir"], ["D:", "dir"]])
    const stat = await host.fs({ op: "stat", path: "/" })
    assert(stat.op === "stat" && stat.stat.kind === "dir" && !stat.stat.writable)
    await assert.rejects(host.fs({ op: "mkdir", path: "/" }), { code: "EACCES" })
    await host.fs({ op: "mkdir", path: "/D:/new" })
    assert.deepEqual(calls, [{ op: "mkdir", path: "D:\\new" }])
    await assert.rejects(host.fs({ op: "remove", path: "/D:" }), { code: "EACCES" })
    await assert.rejects(host.fs({ op: "rename", path: "/C:", to: "/C:/x" }), { code: "EACCES" })
})

test("a directory layout confines paths and protects its root", async () => {
    const root = await mkdtemp(join(tmpdir(), "jazu-host-fs-"))
    await mkdir(join(root, "sub")); await writeFile(join(root, "sub", "a.txt"), "hi")
    const host = create_host_fs({ kind: "directory", root })
    const read = await host.fs({ op: "read", path: "/sub/a.txt", offset: 0, length: 10 })
    assert(read.op === "read" && Buffer.from(read.data, "base64").toString() === "hi")
    await host.fs({ op: "write", path: "/sub/b.txt", offset: 0, data: Buffer.from("x").toString("base64"), truncate: true })
    assert.equal(await readFile(join(root, "sub", "b.txt"), "utf8"), "x")
    await assert.rejects(host.fs({ op: "read", path: "/../outside", offset: 0, length: 1 }), { code: "EINVAL" })
    await assert.rejects(host.fs({ op: "remove", path: "/", recursive: true }), { code: "EACCES" })
    assert.equal(host.virtual(join(root, "sub", "a.txt")), "/sub/a.txt")
    assert.equal(host.native("/sub/a.txt"), join(root, "sub", "a.txt"))
})

test("drive discovery keeps answering drives and ignores slow ones", async () => {
    const drives = await find_drives(async path => path === "C:\\" || path === "E:\\" ? true : path === "F:\\" ? new Promise<boolean>(() => {}) : false, 30)
    assert.deepEqual(drives.map(drive => drive.name), ["C:", "E:"])
})
