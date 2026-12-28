import { test } from "node:test"
import assert from "node:assert/strict"
import { system_files, seed_system_files } from "../../../desk/fs/system.ts"
import { memory_directory } from "../../../desk/fs/memory.ts"
import { computer_directory } from "../../../desk/menu/computes/store.ts"

const id = "00000000-0000-0000-0000-000000000001"

test("virtual system defaults support explicit computer and signed-in account identities", () => {
    const defaults = system_files(), account = system_files({ hostname: "computer-a", account: { name: "eva", email: "eva@example.test", home: "/home/eva" } })
    assert.equal(defaults.passwd.split("\n").filter(Boolean).length, 2)
    assert(defaults.passwd.includes("root::0:0:Administrator:/root:/bin/sh\n"))
    assert(account.passwd.includes("eva::1000:1000:Signed-in user:/home/eva:/bin/sh\n"))
    assert(account.group.includes("eva:x:1000:\n"))
    assert.equal(account.hostname, "computer-a\n")
    assert.equal(account["os-release"], defaults["os-release"])
    assert.throws(() => system_files({ account: { name: "bad:name", email: "x@example.test", home: "/home/x" } }), /Invalid/)
})

test("system initialization preserves existing accounts and fills only absent files", async () => {
    const etc = memory_directory("etc"), custom = "root::0:0:Owner:/root:/bin/sh\nalice::1001:1001:Alice:/home/alice:/bin/sh\n"
    const passwd = await etc.getFileHandle("passwd", { create: true }), writer = await passwd.createWritable!()
    await writer.write(custom); await writer.close()
    await seed_system_files(etc)
    await seed_system_files(etc, system_files({ hostname: "replacement" }))
    assert.equal(await (await passwd.getFile()).text(), custom)
    assert.equal(await (await (await etc.getFileHandle("group")).getFile()).text(), system_files().group)
    assert.equal(await (await (await etc.getFileHandle("hostname")).getFile()).text(), "jasouza\n")
})

test("a directory masking an account file is an error, never a reason to replace it", async () => {
    const etc = memory_directory("etc")
    await etc.getDirectoryHandle("passwd", { create: true })
    await assert.rejects(seed_system_files(etc), error => (error as DOMException).name === "TypeMismatchError")
    assert.equal((await etc.getDirectoryHandle("passwd")).kind, "directory")
})

test("system quota failures propagate instead of yielding a successful empty account database", async () => {
    const etc = memory_directory("etc"), get = etc.getFileHandle.bind(etc), quota = new DOMException("Storage full", "QuotaExceededError")
    etc.getFileHandle = async (name, options) => {
        const file = await get(name, options)
        if (options?.create) file.createWritable = async () => { throw quota }
        return file
    }
    await assert.rejects(seed_system_files(etc), error => error === quota)
})

test("persistent computer initialization preserves account bytes and propagates denied reads", async t => {
    const root = memory_directory("storage"), previous = Object.getOwnPropertyDescriptor(globalThis, "navigator")
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { storage: { getDirectory: async () => root } } })
    t.after(() => { if (previous) Object.defineProperty(globalThis, "navigator", previous); else Reflect.deleteProperty(globalThis, "navigator") })
    const computer = await computer_directory(id, "Computer 1", true), etc = await computer.getDirectoryHandle("etc")
    const passwd = await etc.getFileHandle("passwd"), writer = await passwd.createWritable!()
    const custom = "root::0:0:Owner:/root:/bin/sh\nalice::1001:1001:Alice:/home/alice:/bin/sh\n"
    await writer.write(custom); await writer.close()
    await computer_directory(id, "Renamed computer")
    assert.equal(await (await passwd.getFile()).text(), custom)
    const get = etc.getFileHandle.bind(etc), denied = new DOMException("Account read denied", "NotAllowedError")
    let creates = 0
    etc.getFileHandle = async (name, options) => { if (options?.create) creates++; if (name === "passwd") throw denied; return get(name, options) }
    await assert.rejects(computer_directory(id, "Computer 1"), error => error === denied)
    assert.equal(creates, 0)
    assert.equal(await (await passwd.getFile()).text(), custom)
})
