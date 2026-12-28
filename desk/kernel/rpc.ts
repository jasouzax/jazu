/* Worker-side kernel RPC transport. Runtime adapters retain path, descriptor and errno policy. */
import type { descriptor } from "./wasm_protocol.ts"
import { io_chunk } from "./wasm_protocol.ts"

export type Kernel_Call = (op: string, args?: any) => any

export function worker_rpc(shared: SharedArrayBuffer, send: (value: unknown) => void, fail: (code: number) => never): Kernel_Call {
    const control = new Int32Array(shared, 0, 4)
    const payload = new Uint8Array(shared, 16)
    const decoder = new TextDecoder()
    return (op, args = {}) => {
        Atomics.store(control, 0, 0)
        send({ op, args })
        while (Atomics.load(control, 0) === 0) Atomics.wait(control, 0, 0)
        // Browser TextDecoder rejects SharedArrayBuffer views; copy the reply bytes.
        const reply = JSON.parse(decoder.decode(payload.slice(0, Atomics.load(control, 1))))
        if (reply.error) fail(reply.error)
        return reply.value
    }
}

/** Bound JSON messages and honor partial writes; a stalled descriptor is an error. */
export function write_descriptor(call: Kernel_Call, handle: number, bytes: Uint8Array): number {
    let offset = 0
    while (offset < bytes.length) {
        const chunk = bytes.subarray(offset, offset + io_chunk)
        const count = call("write", { handle, bytes: Array.from(chunk) })
        if (!Number.isInteger(count) || count <= 0 || count > chunk.length) throw new Error("Invalid kernel write count")
        offset += count
    }
    return offset
}

export function write_output(call: Kernel_Call, send: (value: unknown) => void, target: descriptor | undefined, text: string): void {
    if (target) write_descriptor(call, target.handle, new TextEncoder().encode(text))
    else send({ op: "diagnostic", args: { text } })
}
