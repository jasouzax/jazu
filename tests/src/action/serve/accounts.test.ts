import { test } from "node:test"
import assert from "node:assert/strict"
import { hash_password, parse_accounts, account_authenticator } from "../../../../src/action/serve/accounts.ts"
import { host_accounts } from "../../../../cloud/api/auth/host.ts"
import { read_session_hash } from "../../../../cloud/api/auth.ts"
import type { Work_Env } from "../../../../cloud/api/work.ts"
const request = (username: string, password: string) => new Request("http://identity/verify", { method: "POST", body: JSON.stringify({ username, password }) })
test("local credentials are salted, validated, role separated and ignored for UID zero", async () => {
    const hash = await hash_password("synthetic")
    assert.notEqual(hash, await hash_password("synthetic"))
    const accounts = parse_accounts({ ADMIN: "admin:" + hash, USER: "reader:" + hash }, undefined)
    assert.deepEqual(accounts.map(account => account.role), ["owner", "client"])
    assert.deepEqual(parse_accounts({ ADMIN: "invalid", USER: "invalid" }, 0), [])
    assert.throws(() => parse_accounts({ ADMIN: "admin:plain" }, 1000))
    assert.throws(() => parse_accounts({ ADMIN: "same:" + hash, USER: "same:" + hash }, 1000))
    const rotated = parse_accounts({ ADMIN: "admin:" + await hash_password("changed") }, 1000)[0]
    assert.equal(accounts[0].subject, rotated.subject)
    assert.notEqual(accounts[0].version, rotated.version)
    const verify = account_authenticator(accounts)
    for (const account of accounts) {
        const response = await verify(request(account.username, "synthetic"))
        assert.equal(response.status, 200)
        const identity = await response.json()
        assert.equal(identity.role, account.role)
        assert.equal(identity.hash, undefined)
    }
    assert.equal((await verify(request("admin", "wrong"))).status, 401)
    assert.equal((await verify(request("missing", "synthetic"))).status, 401)
})
test("local verifier shares throttling across accounts and limits input", async () => {
    const accounts = parse_accounts({ USER: "reader:" + await hash_password("synthetic") }, 1000)
    let time = 1000
    const verify = account_authenticator(accounts, () => time)
    for (let i = 0; i < 5; i++) assert.equal((await verify(request("missing", "wrong"))).status, 401)
    assert.equal((await verify(request("reader", "synthetic"))).status, 429)
    time += 30001
    assert.equal((await verify(request("reader", "synthetic"))).status, 200)
    assert.equal((await verify(request("reader", "x".repeat(9000)))).status, 413)
})
test("session authority comes from configured accounts and rejects old credentials", async () => {
    const accounts = parse_accounts({ ADMIN: "admin:" + await hash_password("synthetic"), USER: "reader:" + await hash_password("synthetic") }, 1000)
    const publicAccounts = accounts.map(({ hash, ...identity }) => identity)
    let subject = accounts[1].subject
    const env = { HOST_AUTH: {}, HOST_IDENTITY: JSON.stringify(publicAccounts[0]), HOST_ACCOUNTS: JSON.stringify(publicAccounts), DB: { prepare: () => ({ bind: () => ({ first: async () => ({ subject, local_credential: accounts.find(account => account.subject === subject)?.version, last_seen: Date.now() }) }) }) } } as unknown as Work_Env
    assert.equal(host_accounts(env).length, 2)
    assert.equal((await read_session_hash("hash", env, "csrf"))?.role, "client")
    subject = accounts[0].subject
    assert.equal((await read_session_hash("hash", env, "csrf"))?.role, "owner")
    env.HOST_ACCOUNTS = JSON.stringify([{ ...publicAccounts[0], version: "0".repeat(64) }, publicAccounts[1]])
    assert.equal(await read_session_hash("hash", env, "csrf"), null)
    subject = "host:local:removed"
    assert.equal(await read_session_hash("hash", env, "csrf"), null)
})
