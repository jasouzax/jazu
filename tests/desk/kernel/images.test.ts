/** Image contracts distinguish real Emscripten modules from runtime adapters. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { register_wasm, registered_programs, type worker_factory } from "../../../desk/kernel/wasm_host.ts"
import { kernel, reset_kernel, start_process } from "../../../desk/kernel/process.ts"
import { run_worker } from "../../../desk/kernel/worker.ts"
import type { wasm_image, worker_start } from "../../../desk/kernel/wasm_protocol.ts"

test("adapters start without fetching or compiling nominal WASM; compiled images retain integrity", async t => {
    reset_kernel()
    const original = globalThis.fetch, wasm = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0])
    t.after(() => { globalThis.fetch = original; reset_kernel() })
    let downloads = 0, terminated = 0
    const starts: worker_start[] = []
    globalThis.fetch = async () => { downloads++; return new Response(wasm) }
    const factory: worker_factory = () => {
        const worker: ReturnType<worker_factory> = { onmessage: null, onerror: null,
            postMessage(start) { starts.push(start as worker_start); queueMicrotask(() => worker.onmessage?.({ data: { exit: 0 } } as MessageEvent)) },
            terminate() { terminated++ },
        }
        return worker
    }
    const unexpected = async () => { throw new Error("Unexpected filesystem request") }
    kernel.hooks = { programs: async () => registered_programs, fs: () => ({ stat: unexpected, list: unexpected, read: unexpected, write: unexpected, mkdir: unexpected, remove: unexpected, rename: unexpected }) }
    register_wasm({ id: "adapter-test", version: "1", worker: "adapter-worker", runtime: "adapter.mjs", commands: ["adapter-test"] }, factory)
    assert.equal(await start_process(["adapter-test"], { root: true }).done, 0)
    assert.equal(starts[0].runtime, "adapter.mjs")
    assert.equal(starts[0].module, undefined)
    assert.equal(downloads, 0)
    register_wasm({ id: "compiled-test", version: "1", worker: "compiled-worker", wasm: "module.wasm", sha256: createHash("sha256").update(wasm).digest("hex"), commands: ["compiled-test"] }, factory)
    assert.equal(await start_process(["compiled-test"], { root: true }).done, 0)
    assert(starts[1].module instanceof WebAssembly.Module)
    assert.equal(downloads, 1)
    assert.equal(terminated, 2)
    assert.throws(() => register_wasm({ id: "mixed", version: "1", worker: "worker", runtime: "adapter.mjs", wasm: "unused.wasm", sha256: "0".repeat(64), commands: ["mixed"] } as unknown as wasm_image), /nominal WASM/)
    assert.equal(registered_programs.mixed, undefined)
})

test("the Emscripten worker rejects a missing module before constructing a runtime", async () => {
    const messages: unknown[] = []
    await run_worker({ shared: new SharedArrayBuffer(512), pid: 1, ppid: 0, argv: ["compiled"], cwd: "/", env: {}, descriptors: [] }, message => messages.push(message), async () => { throw new Error("must not instantiate") })
    assert.deepEqual(messages, [{ failure: "Compiled program has no WASM module" }])
})

test("registration rejects collisions atomically and respects explicit replacement in either order", () => {
    const first: wasm_image = { id: "owner-test", version: "1", worker: "worker", runtime: "adapter.mjs", commands: ["owner-command-test"] }
    register_wasm(first)
    const original = registered_programs["owner-command-test"]
    const second: wasm_image = { ...first, id: "replacement-test", commands: ["uncommitted-command-test", "owner-command-test"] }
    assert.throws(() => register_wasm(second), /Conflicting command/)
    assert.equal(registered_programs["owner-command-test"], original)
    assert.equal(registered_programs["uncommitted-command-test"], undefined)
    register_wasm({ ...second, replaces: { "owner-command-test": first.id } })
    const replaced = registered_programs["owner-command-test"]
    assert.notEqual(replaced, original)
    register_wasm(first)
    assert.equal(registered_programs["owner-command-test"], replaced)
})
