import { test } from "node:test"
import assert from "node:assert/strict"
import { Views_Client, profile_of } from "../../../desk/host/views.ts"
import type { View_Request } from "../../../shared/host/views.ts"

test("an embedded inspector targets its parent's view and disposes its listener independently", () => {
    const posted: View_Request[] = [], seen: string[] = []
    const client = new Views_Client(message => posted.push(message))
    const parent = client.open("https://parent.test", reply => seen.push(`parent:${reply.type}`))
    const inspector = client.devtools(parent, reply => seen.push(`tools:${reply.type}`))
    assert.deepEqual(posted[1], { type: "view", op: "devtools", id: inspector, target: parent })
    client.handle({ type: "view_focus", id: inspector }); client.close(inspector)
    assert.equal(client.handle({ type: "view_focus", id: inspector }), false)
    assert(client.handle({ type: "view_focus", id: parent }))
    assert.deepEqual(seen, ["tools:view_focus", "parent:view_focus"])
    assert.equal(client.count, 1)
})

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

test("each computer has its own profile and the host keeps the desktop's", () => {
    assert.equal(profile_of("host-computer"), undefined)
    assert.equal(profile_of("host-computer:c"), undefined)
    assert.equal(profile_of("server-personal"), undefined)
    assert.equal(profile_of("personal-server"), undefined)
    assert.equal(profile_of("vfs"), "shared")
    assert.equal(profile_of("3F2504E0-4F89-11D3-9A0C-0305E82C3301"), "3f2504e0-4f89-11d3-9a0c-0305e82c3301")
    assert.notEqual(profile_of("a-computer"), profile_of("b-computer"))
    assert.match(profile_of("Weird name / ../x")!, /^[a-z0-9][a-z0-9_-]{0,63}$/)
    assert.match(profile_of("___")!, /^[a-z0-9][a-z0-9_-]*$/)
})

test("a view opens in a profile and a deleted computer's profile is forgotten", () => {
    const posted: View_Request[] = []
    const client = new Views_Client(message => posted.push(message))
    client.open("https://a.test", () => {}, "work")
    client.open("https://b.test", () => {})
    client.forget("work")
    assert.deepEqual(posted, [{ type: "view", op: "open", id: 1, url: "https://a.test", profile: "work" }, { type: "view", op: "open", id: 2, url: "https://b.test" }, { type: "view", op: "forget", profile: "work" }])
})
