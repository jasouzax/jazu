import { test } from "node:test"
import assert from "node:assert/strict"
import { user_programs } from "../../../desk/work/users.ts"
import type { proc_api, spawn_options } from "../../../desk/kernel/types.ts"

function make_proc(argv: string[], compute: string): { proc: proc_api, out: () => string, err: () => string, spawned: () => Partial<spawn_options>[] } {
    let stdout = "", stderr = ""
    const spawns: Partial<spawn_options>[] = []
    const ac = new AbortController()
    const stream = (append: (s: string) => void) => ({
        write: append,
        end() {},
        eof() {},
        read: async () => null,
        ended: false,
    })
    const proc: proc_api = {
        uid: 1000,
        gid: 1000,
        pid: 1,
        ppid: 0,
        argv,
        cwd: "/home/user",
        env: { JAZU_COMPUTE: compute, HOSTNAME: compute === "vfs" ? "jasouza" : "computer2" },
        stdin: stream(() => {}),
        stdout: stream(s => { stdout += s }),
        stderr: stream(s => { stderr += s }),
        fs: {
            async stat(path) { return path === "/bin/sh" ? { kind: "file", size: 1, writable: false } : null },
            async list() { return [] },
            async read(path) {
                if (path === "/etc/passwd") return "root::0:0:root:/root:/bin/sh\nuser::1000:1000:user:/home/user:/bin/sh\n"
                return ""
            },
            async write() {},
            async mkdir() {},
            async remove() {},
            async rename() {},
        },
        interactive: false,
        signal: ac.signal,
        on_interrupt() {},
        spawn: (_argv, options) => { spawns.push(options); return { pid: 2, done: Promise.resolve(0) } },
        pipe: () => stream(() => {}),
        list_procs: () => [],
        kill: () => false,
        commands: [],
    }
    return { proc, out: () => stdout, err: () => stderr, spawned: () => spawns }
}

test("su is denied on the shared computer and allowed on owned computes", async () => {
    const shared = make_proc(["su", "root"], "vfs")
    assert.equal(await user_programs.su(shared.proc), 1)
    assert.match(shared.err(), /permission denied/)
    assert.equal(shared.spawned().length, 0)

    const owned = make_proc(["su", "root"], "00000000-0000-0000-0000-000000000002")
    assert.equal(await user_programs.su(owned.proc), 0)
    assert.equal(owned.spawned().length, 1)
    assert.equal(owned.spawned()[0].uid, 0)

    const missing_passwd = make_proc(["su", "root"], "00000000-0000-0000-0000-000000000003")
    missing_passwd.proc.fs.read = async () => { throw new Error("No such file or directory") }
    await assert.rejects(user_programs.su(missing_passwd.proc), /No such file/)
    assert.equal(missing_passwd.spawned().length, 0)
})


test("account database failures never recreate or overwrite provider files", async () => {
    for (const argv of [["users"], ["su", "root"], ["useradd", "alice"], ["userdel", "alice"]]) {
        const fixture = make_proc(argv, "00000000-0000-0000-0000-000000000002")
        fixture.proc.uid = 0
        const denied = new Error("Permission denied reading existing account database")
        let writes = 0
        fixture.proc.fs.read = async () => { throw denied }
        fixture.proc.fs.stat = async () => ({ kind: "file", size: 100, writable: false })
        fixture.proc.fs.write = async () => { writes++; assert.fail("existing database must not be overwritten") }
        await assert.rejects(user_programs[argv[0]](fixture.proc), error => error === denied)
        assert.equal(writes, 0)
        assert.equal(fixture.spawned().length, 0)
    }
})
