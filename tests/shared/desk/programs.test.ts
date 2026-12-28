import { test } from "node:test"
import assert from "node:assert/strict"
import { command_owners } from "../../../shared/desk/programs.ts"

test("explicit command replacement wins in either registration order", () => {
    const busybox = { id: "busybox", commands: ["sh", "tree"] }
    const tree = { id: "tree", commands: ["tree"], replaces: { tree: "busybox" } }
    for (const images of [[busybox, tree], [tree, busybox]]) {
        const owners = command_owners(images, true)
        assert.equal(owners.get("tree"), tree)
        assert.equal(owners.get("sh"), busybox)
    }
    assert.equal(command_owners([tree]).get("tree"), tree)
    assert.throws(() => command_owners([tree], true), /Missing replacement target/)
})

test("ambiguous ownership, cycles and invalid declarations fail", () => {
    const one = { id: "one", commands: ["tool"] }, two = { id: "two", commands: ["tool"] }
    assert.throws(() => command_owners([one, two]), /Conflicting command/)
    assert.throws(() => command_owners([{ ...one, replaces: { tool: "two" } }, { ...two, replaces: { tool: "one" } }]), /Cyclic command replacement/)
    for (const commands of [["x", "x"], ["../tool"], ["__proto__"]]) assert.throws(() => command_owners([{ id: "bad", commands }]), /Invalid or duplicate/)
    assert.throws(() => command_owners([one, one]), /Duplicate/)
    assert.throws(() => command_owners([{ ...one, replaces: { absent: "two" } }]), /Invalid command replacement/)
})

test("inherited object properties cannot declare replacements", () => {
    const image = { id: "own-properties", commands: ["toString", "valueOf"], replaces: {} }
    assert.deepEqual([...command_owners([image], true).keys()], image.commands)
    assert.throws(() => command_owners([
        { id: "top", commands: ["x"] },
        { id: "cycle-a", commands: ["x"], replaces: { x: "cycle-b" } },
        { id: "cycle-b", commands: ["x"], replaces: { x: "cycle-a" } },
    ]), /Cyclic/)
})
