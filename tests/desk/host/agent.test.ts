import { test } from "node:test"
import assert from "node:assert/strict"
import { Window_Store } from "../../../desk/server/windows.ts"
import { compute_of } from "../../../desk/host/agent.ts"
import { Server_Link } from "../../../desk/server/link.ts"
import { Host_Socket, pick_agent, host_link, start_host_agent, stop_host_agent } from "../../../desk/host/agent.ts"
import { host_window_id_of, window_id_of, window_uri } from "../../../desk/server/windows.ts"

test("the socket carries the server protocol in agent envelopes and acknowledges pictures", () => {
    const posted: any[] = []
    const socket = new Host_Socket(message => posted.push(message))
    assert.deepEqual(posted, [{ type: "agent", op: "open" }])
    const opened: string[] = [], received: unknown[] = []
    socket.onopen = () => opened.push("open"); socket.onmessage = event => received.push(event.data)
    socket.send('{"t":"auto_state"}')
    assert.equal(posted.length, 1, "nothing is sent before the channel opened")
    socket.deliver({ type: "agent_open" })
    socket.send("ping")
    socket.send('{"t":"auto_state"}')
    assert.deepEqual(posted.slice(1), [{ type: "agent", op: "send", data: '{"t":"auto_state"}' }])
    socket.deliver({ type: "agent_text", data: "hello" })
    socket.deliver({ type: "agent_binary", data: new Uint8Array([1, 2, 3]) })
    assert.equal(received[0], "hello")
    assert(received[1] instanceof ArrayBuffer && received[1].byteLength === 3)
    assert.deepEqual(posted.at(-1), { type: "agent", op: "ack", bytes: 3 })
    let closed = 0; socket.onclose = () => closed++
    socket.deliver({ type: "agent_closed" })
    assert.equal(closed, 1); assert.equal(socket.readyState, 3)
})

test("a Server_Link over the host socket becomes connected on the welcome frame", () => {
    const posted: any[] = []
    let socket!: Host_Socket
    const link = new Server_Link({ url: "jazu-host:agent", make_socket: () => (socket = new Host_Socket(message => posted.push(message))) })
    link.open()
    socket.deliver({ type: "agent_open" })
    socket.deliver({ type: "agent_text", data: JSON.stringify({ t: "welcome", node: "host", peer: "local", online: true }) })
    assert(link.connected && link.online)
    link.send({ t: "auto_start", path: "/a.auto.js" })
    assert.deepEqual(posted.at(-1), { type: "agent", op: "send", data: JSON.stringify({ t: "auto_start", path: "/a.auto.js" }) })
    link.close()
})

const owner_store = new Window_Store(), owner_link = new Server_Link({ url: "x", make_socket: () => { throw new Error("unused") } })
let selected = "vfs", owner: { link: Server_Link, windows: Window_Store } | null = null
const deps = { selected: () => selected, owner: () => owner }
const agent_for = (item: { path: string }, compute?: () => string) => { if (compute) selected = compute(); return pick_agent(item, deps) }

test("a window picks the agent of the compute it was opened from and keeps it", () => {
    assert.equal(host_link(), null)
    const item = { path: "/home/a.auto.js" }
    assert.equal(agent_for(item, () => "host-computer"), null, "no host link yet")
    const link = start_host_agent(() => new Host_Socket(() => {}))
    assert.equal(host_link(), link)
    const other = { path: "/b.auto.js" }
    const first = agent_for(other, () => "host-computer")
    assert(first?.host && first.link === link)
    assert.equal(agent_for(other, () => "vfs")?.host, true, "the stamp survives a change of the selected compute")
    assert.equal(agent_for({ path: "/c.auto.js" }, () => "vfs"), null, "the shared computer has no automation of its own")
    assert(agent_for({ path: "host:window:3" }, () => "vfs")?.host)
    assert.equal(agent_for({ path: "server:window:3" }, () => "host-computer"), null)
    // A new file in the same window is decided again
    const moving: { path: string } = { path: "/d.auto.js" }
    agent_for(moving, () => "vfs"); moving.path = "/e.auto.js"
    assert(agent_for(moving, () => "host-computer")?.host)
    owner = { link: owner_link, windows: owner_store }
    assert.equal(agent_for({ path: "/f.auto.js" }, () => "personal-server")?.link, owner_link, "a personal server keeps its own runner")
    owner = null
    stop_host_agent()
    assert.equal(host_link(), null)
})

test("host and server windows have distinct addresses", () => {
    assert.equal(window_uri(4), "server:window:4")
    assert.equal(window_uri(4, true), "host:window:4")
    assert.equal(host_window_id_of("host:window:4"), 4)
    assert.equal(host_window_id_of("server:window:4"), null)
    assert.equal(window_id_of("host:window:4"), null)
    assert.equal(host_window_id_of("host:window:x"), null)
})

test("a window remembers the computer it was opened from", () => {
    const item = { path: "/a.auto.site" }
    assert.equal(compute_of(item, () => "vfs"), "vfs")
    assert.equal(compute_of(item, () => "other"), "other".length ? "vfs" : "", "the first computer stays")
    item.path = "/b.auto.site"
    assert.equal(compute_of(item, () => "other"), "other", "a new file is decided again")
    assert.equal(compute_of({ path: "host:window:3" }, () => "vfs"), "host-computer")
    item.path = "https://example.com"
    compute_of(item, () => "host-computer", "child")
    assert.equal(compute_of(item, () => "host-computer"), "child", "browser navigation can retain its original compute before asynchronous rendering")
})
