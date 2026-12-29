import { test } from "node:test"
import assert from "node:assert/strict"
import { load_desktop } from "../../../src/gui/load.ts"

test("desktop navigation recovers after the network service restarts", async t => {
    t.mock.method(console, "warn", () => {})
    let attempts = 0
    const url = "http://127.0.0.1:12345/desk"
    await load_desktop({ isDestroyed: () => false, async loadURL(target) {
        assert.equal(target, url + "/")
        if (++attempts === 1) throw Object.assign(new Error("Network service restarting"), { code: "ERR_FAILED", errno: -2 })
    } }, url)
    assert.equal(attempts, 2)
})

test("desktop startup uses directory URLs without changing files, queries or fragments", async () => {
    for (const [source, expected] of [
        ["http://localhost:12345/desk?mode=edit#window", "http://localhost:12345/desk/?mode=edit#window"],
        ["https://127.0.0.1/ja/projects/jazu", "https://127.0.0.1/ja/projects/jazu/"],
        ["http://localhost/desk/index.html?mode=edit#window", "http://localhost/desk/index.html?mode=edit#window"],
        ["http://localhost/", "http://localhost/"],
        ["http://localhost/desk/", "http://localhost/desk/"],
    ]) {
        await load_desktop({ isDestroyed: () => false, async loadURL(target) { assert.equal(target, expected) } }, source)
    }
})

test("desktop startup stops retrying persistent network failures", async t => {
    t.mock.method(console, "warn", () => {})
    let attempts = 0
    const failure = Object.assign(new Error("Network service unavailable"), { code: "ERR_FAILED" })
    await assert.rejects(load_desktop({ isDestroyed: () => false, async loadURL() { attempts++; throw failure } }, "http://localhost/desk"), error => error === failure)
    assert.equal(attempts, 4)
})

test("desktop startup preserves certificate errors and closed windows", async () => {
    for (const [code, destroyed] of [["ERR_CERT_AUTHORITY_INVALID", false], ["ERR_ABORTED", false], ["ERR_FAILED", true]] as const) {
        let attempts = 0
        const failure = Object.assign(new Error(code), { code })
        await assert.rejects(load_desktop({ isDestroyed: () => destroyed, async loadURL() { attempts++; throw failure } }, "https://localhost/desk"), error => error === failure)
        assert.equal(attempts, 1)
    }
})
