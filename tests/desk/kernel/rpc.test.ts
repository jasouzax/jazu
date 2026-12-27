import { test } from "node:test"
import assert from "node:assert/strict"
import { worker_rpc, write_descriptor } from "../../../desk/kernel/rpc.ts"
import { io_chunk, rpc_capacity, errno } from "../../../desk/kernel/wasm_protocol.ts"

test("RPC decodes byte replies and delegates errno policy", () => {
    const shared = new SharedArrayBuffer(rpc_capacity), control = new Int32Array(shared, 0, 4)
    let error = false
    const rpc = worker_rpc(shared, message => {
        assert.deepEqual(message, { op: "stat", args: { path: "/日本語" } })
        const bytes = new TextEncoder().encode(JSON.stringify(error ? { error: errno.ENOENT } : { value: { name: "日本語" } }))
        new Uint8Array(shared, 16).set(bytes); Atomics.store(control, 1, bytes.length); Atomics.store(control, 0, 1)
    }, code => { throw Object.assign(new Error("kernel error"), { errno: code }) })
    assert.deepEqual(rpc("stat", { path: "/日本語" }), { name: "日本語" })
    error = true
    assert.throws(() => rpc("stat", { path: "/日本語" }), { errno: errno.ENOENT })
})

test("descriptor output preserves large binary data through partial writes", () => {
    const input = Uint8Array.from({ length: rpc_capacity * 2 }, (_, i) => i % 256), output: number[] = []
    const written = write_descriptor((op, args) => {
        assert.equal(op, "write"); assert.equal(args.handle, 7); assert(args.bytes.length <= io_chunk)
        const n = Math.min(7777, args.bytes.length); output.push(...args.bytes.slice(0, n)); return n
    }, 7, input)
    assert.equal(written, input.length)
    assert.deepEqual(new Uint8Array(output), input)
    for (const invalid of [0, -1, NaN, 1.5, io_chunk + 1]) assert.throws(() => write_descriptor(() => invalid, 7, input), /write count/)
})
