import { test } from "node:test"
import assert from "node:assert/strict"
import { bounded_json } from "../../../shared/http/json.ts"

function request(body: string | Uint8Array, type = "application/json") {
    return new Request("https://fixture.test/", { method: "POST", headers: { "content-type": type }, body: body as BodyInit })
}

test("bounded JSON accepts exactly the caller's byte limit and rejects malformed bodies", async () => {
    const text = JSON.stringify({ text: "日本語" }), size = new TextEncoder().encode(text).length
    assert.deepEqual(await bounded_json(request(text), size), { text: "日本語" })
    await assert.rejects(bounded_json(request(text), size - 1), /too large/)
    for (const body of ["[]", "null", "42", '"text"', "{"]) await assert.rejects(bounded_json(request(body)))
    await assert.rejects(bounded_json(request(new Uint8Array([123,34,120,34,58,34,255,34,125]))), /encoded data|encoding/i)
    await assert.rejects(bounded_json(request("{}", "text/plain")), /application\/json/)
})

test("bounded JSON cancels an oversized stream without draining its remaining chunks", async () => {
    let cancelled = false, reads = 0
    const stream = new ReadableStream<Uint8Array>({
        pull(controller) { reads++; controller.enqueue(new Uint8Array(7000).fill(32)) },
        cancel() { cancelled = true },
    }, { highWaterMark: 0 })
    const input = new Request("https://fixture.test/", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" } as RequestInit)
    await assert.rejects(bounded_json(input, 12000), /too large/)
    assert.equal(cancelled, true)
    assert.equal(reads, 2)
})
