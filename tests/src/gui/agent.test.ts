import { test } from "node:test"
import assert from "node:assert/strict"
import { join } from "node:path"
import { host_agent, navigation_detaches } from "../../../src/gui/host/agent.ts"
import { create_host_fs } from "../../../shared/host/computer.ts"
import type { Host_Automation, Host_Output } from "../../../shared/host/agent.ts"

function setup() {
    const sent: any[] = []
    const window = { isDestroyed: () => false, webContents: { send: (_channel: string, message: unknown) => sent.push(message) } } as never
    const log: string[] = []
    let output: Host_Output | null = null
    const automation: Host_Automation = {
        attach: value => { output = value; log.push("attach"); value.text('{"t":"welcome"}') },
        detach: () => { output = null; log.push("detach") },
        receive: frame => { log.push(`receive ${frame}`) },
        dispose: async () => { log.push("dispose") },
    }
    let loads = 0, options: any
    const host = create_host_fs({ kind: "directory", root: "/tmp" })
    const agent = host_agent(window, "/runtime", host, async value => { loads++; options = value; return automation })
    return { agent, sent, log, loads: () => loads, options: () => options, output: () => output! }
}
const tick = () => new Promise(resolve => setImmediate(resolve))

test("nothing is loaded until a page opens the automation channel", async () => {
    const { agent, loads } = setup()
    assert.equal(agent.receive({ type: "desktop" }), false)
    assert.equal(loads(), 0)
    await agent.dispose()
    assert.equal(loads(), 0)
})

test("a page attaches, sends frames and receives replies", async () => {
    const { agent, sent, log, options } = setup()
    assert(agent.receive({ type: "agent", op: "open" }))
    await tick()
    assert.deepEqual(sent.map(message => message.type), ["agent_open", "agent_text"])
    agent.receive({ type: "agent", op: "send", data: '{"t":"auto_state"}' })
    await tick()
    assert(log.includes('receive {"t":"auto_state"}'))
    assert.equal(options().native_path("/x/a.auto.js"), join("/tmp", "x", "a.auto.js"))
    assert.equal(agent.receive({ type: "agent", op: "send", data: 5 }), false)
})

test("unacknowledged pictures are counted so the automation can drop frames", async () => {
    const { agent, sent, output } = setup()
    agent.receive({ type: "agent", op: "open" }); await tick()
    output().binary(new Uint8Array(1000)); output().binary(new Uint8Array(500))
    assert.equal(output().buffered(), 1500)
    assert.equal(sent.filter(message => message.type === "agent_binary").length, 2)
    agent.receive({ type: "agent", op: "ack", bytes: 1000 })
    assert.equal(output().buffered(), 500)
    agent.receive({ type: "agent", op: "ack", bytes: 99999 })
    assert.equal(output().buffered(), 0)
})

test("closing, navigating away and quitting release the automation", async () => {
    const { agent, log, sent } = setup()
    agent.receive({ type: "agent", op: "open" }); await tick()
    agent.receive({ type: "agent", op: "close" }); await tick()
    assert.equal(sent.at(-1).type, "agent_closed")
    assert(log.includes("detach"))
    agent.receive({ type: "agent", op: "send", data: "{}" }); await tick()
    assert(!log.some(line => line.startsWith("receive")), "frames after close are ignored")
    await agent.dispose()
    assert(log.includes("dispose"))
})

test("a runtime that cannot load is reported to the page", async () => {
    const sent: any[] = []
    const window = { isDestroyed: () => false, webContents: { send: (_channel: string, message: unknown) => sent.push(message) } } as never
    const agent = host_agent(window, "/runtime", create_host_fs({ kind: "directory", root: "/tmp" }), async () => { throw new Error("no runtime") })
    agent.receive({ type: "agent", op: "open" }); await tick()
    assert.deepEqual(sent, [{ type: "agent_error", message: "no runtime" }])
})

test("only a real page load detaches the page; history.pushState keeps the connection", () => {
    assert.equal(navigation_detaches(false, true), true)
    assert.equal(navigation_detaches(true, true), false, "the desk changes its address while you work")
    assert.equal(navigation_detaches(false, false), false, "frames inside the page do not matter")
})
