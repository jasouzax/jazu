/* Adapter contract tests: real runtime code, deterministic kernel and compiler boundaries. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { build } from "esbuild"
import { rpc_capacity, io_chunk, type worker_start } from "../../desk/kernel/wasm_protocol.ts"
import { run_program as python } from "../../desk/program/python_suite/runtime.ts"

async function load(file: string, dependency: RegExp, source: string): Promise<any> {
    const result = await build({ entryPoints: [file], bundle: true, write: false, platform: "node", format: "cjs", plugins: [{
        name: "compiler-fixture", setup(build) {
            build.onResolve({ filter: dependency }, args => ({ path: args.path, namespace: "fixture" }))
            build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: source }))
        },
    }] })
    const module = { exports: {} }
    new Function("module", "exports", result.outputFiles[0].text)(module, module.exports)
    return module.exports
}
function start(argv: string[]): worker_start {
    return { shared: new SharedArrayBuffer(rpc_capacity), module: new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0])), pid: 2, ppid: 1, argv, cwd: "/project", env: {}, descriptors: [] }
}

test("Python package and environment commands fail without fabricated output or filesystem writes", async () => {
    for (const argv of [["pip", "install", "no-such-package"], ["pip3", "list"], ["pip", "--version"], ["venv", "/env"], ["python", "-m", "pip", "install", "no-such-package"], ["python3", "-m", "venv", "/env"]]) {
        const messages: any[] = []
        await python(start(argv), value => messages.push(value))
        assert.deepEqual(messages.at(-1), { exit: 1 }, argv.join(" "))
        assert.match(messages.map(m => m.args?.text || "").join(""), /unsupported/)
        assert(messages.every(m => m.op === "diagnostic" || "exit" in m), "must not fabricate filesystem state")
    }
})

test("compiler preserves source paths, nested headers, include flags and large binary files", async () => {
    const global = globalThis as any
    const bytes = Uint8Array.from({ length: rpc_capacity + 12345 }, (_, i) => i % 251)
    const sources = new Map<string, Uint8Array>([["/project/a/main.c", bytes], ["/project/b/main.c", new TextEncoder().encode("int b;" )], ["/project/a/local.h", new Uint8Array([42])], ["/sdk/nested/lib.h", new Uint8Array([43])]])
    const dirs = new Set(["/project/a", "/project/b", "/sdk", "/sdk/nested"]), handles = new Map<number, { path: string, offset: number }>()
    let next = 10, closed = 0, request: any
    global.__jazu_compile_fixture = async (req: any) => { request = req; return { exitCode: 0, stdout: "", stderr: "", outputBytes: bytes } }
    try {
        const runtime = await load("desk/program/gcc/runtime.ts", /^\.\/service\.ts$/, "export const compile_with_llvm = req => globalThis.__jazu_compile_fixture(req)")
        let input = start(["gcc", "a/main.c", "b/main.c", "-I", "/sdk", "-o", "result"])
        const messages: any[] = []
        const send = (message: any) => {
            messages.push(message)
            if (!message.op || message.op === "diagnostic") return
            const a = message.args, handle = handles.get(a.handle)
            let value: any
            switch (message.op) {
                case "stat": assert(dirs.has(a.path) || sources.has(a.path), a.path); value = { mode: dirs.has(a.path) ? 0o40755 : 0o100644, size: sources.get(a.path)?.length || 0 }; break
                case "list": value = [...dirs, ...sources.keys()].filter(p => p.startsWith(a.path + "/") && !p.slice(a.path.length + 1).includes("/")).map(p => p.slice(a.path.length + 1)); break
                case "open": value = next++; handles.set(value, { path: a.path, offset: 0 }); break
                case "close": assert(handles.delete(a.handle)); closed++; value = 0; break
                case "read": assert(a.length <= io_chunk); value = [...sources.get(handle!.path)!.subarray(handle!.offset, handle!.offset + Math.min(a.length, 11333))]; handle!.offset += value.length; break
                case "create": sources.set(a.path, new Uint8Array()); value = 0; break
                case "write": {
                    assert(a.bytes.length <= io_chunk)
                    const count = Math.min(a.bytes.length, 8191), old = sources.get(handle!.path)!, result = new Uint8Array(old.length + count)
                    result.set(old); result.set(a.bytes.slice(0, count), old.length); sources.set(handle!.path, result); value = count; break
                }
                default: throw new Error(`Unexpected operation ${message.op}`)
            }
            const encoded = new TextEncoder().encode(JSON.stringify({ value })), control = new Int32Array(input.shared, 0, 4)
            new Uint8Array(input.shared, 16).set(encoded); Atomics.store(control, 1, encoded.length); Atomics.store(control, 0, 1)
        }
        await runtime.run_program(input, send)
        assert.deepEqual(messages.at(-1), { exit: 0 })
        assert.deepEqual(request.sources.map((src: any) => src.name), ["/project/a/main.c", "/project/b/main.c"])
        assert.deepEqual(request.sources[0].content, bytes)
        assert.deepEqual(Object.keys(request.includes).sort(), ["/project/a/local.h", "/sdk/nested/lib.h"])
        assert(request.args.includes("-I/sdk"))
        assert.deepEqual(sources.get("/project/result"), bytes)
        assert.equal(handles.size, 0); assert.equal(closed, 5)
        global.__jazu_compile_fixture = async (req: any) => { request = req; return { exitCode: 0, stdout: "", stderr: "" } }
        messages.length = 0
        input = start(["gcc", "a/main.c", "-o", "missing"])
        await runtime.run_program(input, send)
        assert.deepEqual(messages.at(-1), { exit: 1 })
        assert.equal(sources.has("/project/missing"), false)
        messages.length = 0
        input = start(["gcc", "a/main.c", "-E"])
        await runtime.run_program(input, send)
        assert.deepEqual(messages.at(-1), { exit: 0 })
        assert.equal(request.outputName, "-")
        messages.length = 0
        global.__jazu_compile_fixture = async (req: any) => { request = req; return { exitCode: 0, stdout: "fixture backend version", stderr: "" } }
        await runtime.run_program(start(["gcc", "--version"]), (value: unknown) => messages.push(value))
        assert.deepEqual(request.args, ["--version"])
        assert.deepEqual(request.sources, [])
        assert.match(messages[0].args.text, /fixture backend version/)
        assert.deepEqual(messages.at(-1), { exit: 0 })
    } finally { delete global.__jazu_compile_fixture }
})

test("compiler service fails on missing output and permits preprocessing and syntax checks", async () => {
    const global = globalThis as any, calls: string[][] = []
    let closed = 0, reads = 0, exitCode = 0, clientsClosed = 0
    global.__jazu_wasmer_fixture = class {
        async close() { clientsClosed++ }
        packages = { load: async () => ({}) }
        sandboxes = { create: async () => ({
            command(_name: string, args: string[]) { calls.push(args); return { run: async () => ({ exitCode, stdout: { bytes: new TextEncoder().encode("compiler output") }, stderr: { bytes: new Uint8Array() } }) } },
            fs: { readFile: async () => { reads++; throw new Error("fixture missing output") } },
            close: async () => { closed++ },
        }) }
    }
    try {
        const service = await load("desk/program/gcc/service.ts", /^@wasmer\/sdk$/, "export const Wasmer = globalThis.__jazu_wasmer_fixture")
        const sources = [{ name: "/project/main.c", content: "int main(){}" }]
        const missing = await service.compile_with_llvm({ sources })
        assert.equal(missing.exitCode, 1); assert.match(missing.stderr, /Cannot read compiler output/)
        for (const options of [{ args: ["-E"], outputName: "-" }, { args: ["-fsyntax-only"] }, { sources: [], args: ["--version"], outputName: "-" }]) {
            assert.equal((await service.compile_with_llvm({ sources, ...options })).exitCode, 0)
        }
        assert.equal(reads, 1); assert.equal(closed, 4)
        assert.deepEqual(calls.at(-1), ["--version"])
        exitCode = 2
        assert.equal((await service.compile_with_llvm({ sources })).exitCode, 2)
        assert.equal(reads, 1); assert.equal(closed, 5)
        await service.cleanup_llvm()
        await service.cleanup_llvm()
        assert.equal(clientsClosed, 1)
    } finally { delete global.__jazu_wasmer_fixture }
})
