import { test } from "node:test"
import assert from "node:assert/strict"
import {
    resource_rights,
    is_resource_owner,
    filesystem_allowed,
    validate_resource_access
} from "../../shared/resource_access.ts"
import { compute_access, node_rights, validate_node_access } from "../../shared/node_access.ts"
const eva = { subject: "jazu:eva", account: "eva@example.com", owner: false, passkeys: 0, verified: false }
test("explicit owners and independent rights replace website-owner and legacy user authority", () => {
    const policy = {
        owners: ["eva@example.com"],
        members: { "john@ppl.example.com": "rw" },
        owner: true,
        users: ["site-owner"],
        member_root: "/shared",
        passkeys: 0 as const
    }
    assert.equal(compute_access(policy, { ...eva, subject: "site-owner", account: undefined, owner: true }), null)
    assert.equal(compute_access(policy, eva), "control")
    assert(is_resource_owner(policy, eva))
    for (const grants of ["", "r", "w", "x", "rw", "rx", "wx", "rwx"]) {
        const access = { owners: [], members: { [eva.account]: grants }, member_root: "/shared", passkeys: 0 as const },
            rights = node_rights(access, eva)
        assert.deepEqual(rights, {
            read: grants.includes("r"),
            write: grants.includes("w"),
            execute: grants.includes("x")
        })
        assert.equal(filesystem_allowed(rights, "read"), grants.includes("r"))
        assert.equal(filesystem_allowed(rights, "write"), grants.includes("w"))
        assert.equal(filesystem_allowed(rights, "copy"), grants.includes("r") && grants.includes("w"))
        assert.equal(compute_access(access, eva) === "control", grants === "rwx")
    }
    assert.deepEqual(
        resource_rights(policy, { subject: "google:eva" }),
        { read: false, write: false, execute: false },
        "Google email is not a JAZU account"
    )
})
test("resource schemas reject malformed identities, ambiguous rights and unscoped project definitions", () => {
    assert.throws(() => validate_node_access({ owners: [], members: { "eva@example.com": "r" } }), /member_root/)
    for (const policy of [
        { owners: ["UPPER@EXAMPLE.COM"] },
        { owners: ["eva@example.com", "eva@example.com"] },
        { members: { "eva@example.com": "wr" } },
        { members: [] },
        { members: { "eva@example.com": true } }
    ])
        assert.throws(() => validate_resource_access(policy as any))
    for (const share of [
        { root: "relative", owners: [] },
        { root: "/shared" },
        { root: "/shared", owners: [], actions: { run: { command: "node", shell: true } } }
    ])
        assert.throws(() => validate_node_access({ projects: { calc: share } }))
})
