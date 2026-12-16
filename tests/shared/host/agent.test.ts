import { test } from "node:test"
import assert from "node:assert/strict"
import { parse_agent_envelope, parse_host_frame } from "../../../shared/host/agent.ts"

test("only scripts, sites, windows and clipboard frames reach the host's automation", () => {
    for (const t of ["auto_start", "auto_stop", "auto_state", "site_open", "feed_watch", "window_input", "window_create", "clipboard_paste"]) assert(parse_host_frame(JSON.stringify({ t })), t)
    for (const t of ["fs", "pty_open", "pty_input", "fastfetch", "welcome", "nonsense"]) assert.equal(parse_host_frame(JSON.stringify({ t })), null, t)
    assert.equal(parse_host_frame("not json"), null)
    assert.equal(parse_host_frame(42), null)
})

test("envelopes are validated field by field", () => {
    assert.deepEqual(parse_agent_envelope({ type: "agent", op: "open" }), { type: "agent", op: "open" })
    assert.deepEqual(parse_agent_envelope({ type: "agent", op: "send", data: "x" }), { type: "agent", op: "send", data: "x" })
    assert.deepEqual(parse_agent_envelope({ type: "agent", op: "ack", bytes: 5 }), { type: "agent", op: "ack", bytes: 5 })
    for (const bad of [null, "x", { type: "desktop" }, { type: "agent", op: "send" }, { type: "agent", op: "ack", bytes: -1 }, { type: "agent", op: "ack", bytes: NaN }, { type: "agent", op: "run" }]) assert.equal(parse_agent_envelope(bad), null)
})
