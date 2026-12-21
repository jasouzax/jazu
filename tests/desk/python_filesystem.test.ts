import { test } from "node:test"
import assert from "node:assert/strict"
import * as fs from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve, relative } from "node:path"
import { loadPyodide } from "pyodide"
import { absolute_path, mount_filesystem } from "../../desk/program/python_suite/filesystem.ts"

test("Python reads and edits mounted workspace files without replacing its standard library", { timeout: 120000 }, async () => {
    const root = fs.mkdtempSync(join(tmpdir(), "jazu-python-fs-")), handles = new Map<number, { fd: number, offset: number }>()
    let next = 1
    const py = await loadPyodide({ indexURL: resolve("node_modules/pyodide") })
    const file = (path: string) => { const target = resolve(root, "." + path); assert(!relative(root, target).startsWith("..")); return target }
    const info = (value: fs.Stats) => ({ size: value.size, mode: value.isDirectory() ? 0o40755 : 0o100644, ino: value.ino, mtime: value.mtimeMs })
    const rpc = (op: string, a: any = {}): any => {
        try {
            const handle = handles.get(a.handle)!
            switch (op) {
                case "stat": return info(fs.statSync(file(a.path)))
                case "fstat": return info(fs.fstatSync(handle.fd))
                case "list": return fs.readdirSync(file(a.path))
                case "open": { const id = next++; handles.set(id, { fd: fs.openSync(file(a.path), (a.flags & 3) === 0 ? "r" : "r+"), offset: 0 }); return id }
                case "close": fs.closeSync(handle.fd); handles.delete(a.handle); return 0
                case "seek": handle.offset = a.whence === 0 ? a.offset : a.whence === 2 ? fs.fstatSync(handle.fd).size + a.offset : handle.offset + a.offset; return handle.offset
                case "read": { const b = Buffer.alloc(a.length), n = fs.readSync(handle.fd, b, 0, b.length, handle.offset); handle.offset += n; return [...b.subarray(0, n)] }
                case "write": { const b = Buffer.from(a.bytes), n = fs.writeSync(handle.fd, b, 0, b.length, handle.offset); handle.offset += n; return n }
                case "create": if ((a.mode & 0o170000) === 0o40000) fs.mkdirSync(file(a.path)); else fs.writeFileSync(file(a.path), ""); return 0
                case "setattr": if (a.size !== undefined) fs.truncateSync(file(a.path), a.size); return 0
                case "rename": fs.renameSync(file(a.from), file(a.to)); return 0
                case "remove": if (a.directory) fs.rmdirSync(file(a.path)); else fs.unlinkSync(file(a.path)); return 0
                case "chdir": return 0
                default: throw new Error(op)
            }
        } catch (error) { const code = (error as NodeJS.ErrnoException).code; if (code) throw new py.FS.ErrnoError(code === "ENOENT" ? 44 : code === "EEXIST" ? 20 : code === "ENOTDIR" ? 54 : 2); throw error }
    }
    try {
        fs.mkdirSync(join(root, "srv/projects/sample2"), { recursive: true }); fs.mkdirSync(join(root, "tmp"))
        fs.mkdirSync(join(root, "home/user"), { recursive: true })
        fs.writeFileSync(join(root, "srv/projects/sample2/helper.py"), "VALUE = 42\n")
        fs.writeFileSync(join(root, "srv/projects/sample2/test.py"), "print('Hello Sample')\n")
        fs.writeFileSync(join(root, "root.txt"), "shared root")
        assert.equal(absolute_path("/srv/projects/sample2", "./test.py"), "/srv/projects/sample2/test.py")
        mount_filesystem(py.FS, rpc, "/srv/projects/sample2")
        assert.equal(py.runPython("open('test.py').read()"), "print('Hello Sample')\n")
        py.runPython("import math, json, os, helper; assert helper.VALUE == 42; assert math.sqrt(9) == 3; assert os.getcwd() == '/srv/projects/sample2'\nwith open('bytes.bin', 'wb') as f: f.write(bytes(range(256)) * 800)\nwith open('bytes.bin', 'ab') as f: f.write(b'end')\nos.rename('bytes.bin', 'result.bin')\nassert 'result.bin' in os.listdir('.')\nwith open('/tmp/shared.txt', 'w') as f: f.write('shared')\nassert open('/jazu/root.txt').read() == 'shared root'\n")
        assert.equal(fs.readFileSync(join(root, "srv/projects/sample2/result.bin")).length, 204803)
        assert.equal(fs.readFileSync(join(root, "tmp/shared.txt"), "utf8"), "shared")
        fs.writeFileSync(join(root, "srv/projects/sample2/test.py"), "changed outside Python")
        assert.equal(py.runPython("open('test.py').read()"), "changed outside Python")
    } finally { for (const h of handles.values()) fs.closeSync(h.fd); fs.rmSync(root, { recursive: true, force: true }) }
})
