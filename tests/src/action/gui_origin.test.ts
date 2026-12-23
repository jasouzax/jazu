import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { origin_port_file, save_origin_port, saved_origin_port } from "../../../src/action/gui_origin.ts"

test("a fresh checkout has no saved port, so the desktop asks for any port", async () => {
    assert.equal(await saved_origin_port(await mkdtemp(path.join(tmpdir(), "jazu-origin-"))), "0")
})

test("the port a start got is the one the next start asks for", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "jazu-origin-"))
    await save_origin_port(root, "52061")
    assert.equal(await saved_origin_port(root), "52061")
    await save_origin_port(root, "49466")
    assert.equal(await saved_origin_port(root), "49466")
})

test("a damaged saved port is reported, not replaced", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "jazu-origin-"))
    await save_origin_port(root, "1")
    await writeFile(origin_port_file(root), "70000\n")
    await assert.rejects(saved_origin_port(root), /Invalid saved desktop port/)
    await writeFile(origin_port_file(root), "abc\n")
    await assert.rejects(saved_origin_port(root), /Invalid saved desktop port/)
})
