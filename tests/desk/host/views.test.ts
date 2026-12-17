import { test } from "node:test"
import assert from "node:assert/strict"
import { Views_Client } from "../../../desk/host/views.ts"
import type { View_Request } from "../../../shared/host/views.ts"

test("the client numbers views, posts requests and routes replies by id", () => {
    const posted: View_Request[] = []
    const client = new Views_Client(message => posted.push(message))
    const seen: string[] = []
    const a = client.open("https://a.test", reply => seen.push(`a:${reply.type}`))
    const b = client.open("https://b.test", reply => seen.push(`b:${reply.type}`))
    assert.deepEqual([a, b], [1, 2])
    client.bounds(a, 1, 2, 3, 4); client.command(a, "show"); client.navigate(b, "https://c.test"); client.command(b, "back")
    assert.deepEqual(posted.map(item => item.op), ["open", "open", "bounds", "show", "navigate", "back"])
    assert(client.handle({ type: "view_state", id: a, url: "https://a.test", title: "A", loading: false, back: false, forward: false }))
    assert(client.handle({ type: "view_focus", id: b }))
    assert.equal(client.handle({ type: "view_focus", id: 99 }), false)
    assert.deepEqual(seen, ["a:view_state", "b:view_focus"])
})

test("closing a view removes its listener and tells Electron once", () => {
    const posted: View_Request[] = []
    const client = new Views_Client(message => posted.push(message))
    const id = client.open("https://a.test", () => {})
    client.close(id); client.close(id)
    assert.equal(posted.filter(item => item.op === "close").length, 1)
    assert.equal(client.count, 0)
    assert.equal(client.handle({ type: "view_focus", id }), false)
})

test("a view that Electron lost is forgotten", () => {
    const client = new Views_Client(() => {})
    const got: string[] = []
    const id = client.open("https://a.test", reply => got.push(reply.type))
    client.handle({ type: "view_gone", id })
    assert.deepEqual(got, ["view_gone"]); assert.equal(client.count, 0)
})
