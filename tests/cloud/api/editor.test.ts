import { test } from "node:test"
import assert from "node:assert/strict"
import { editor_route } from "../../../cloud/api/editor.ts"
import { auth_hash } from "../../../cloud/api/auth.ts"
import { verify_origin } from "../../../shared/sign.ts"
import type { worker_env } from "../../../cloud/router/index.ts"

function fixture(owner = true, locked = false): worker_env {
    return { GOOGLE_ADMIN_SUB: owner ? "owner" : "another-subject", DOMAIN: "example.com", PAGES_ORIGIN: "https://pages.example.com", PERSONAL_ORIGIN: "https://editor.example.com", ORIGIN_HMAC_SECRET: "k".repeat(40), DB: { prepare() { return { bind() { return this }, async first<T>() { return { subject: "owner", email: "owner@example.com", name: "Owner", last_seen: Date.now(), passkey_count: 2, stepup_verified: locked ? null : Date.now() } as T }, async all<T>() { return { results: [] as T[] } }, async run() {} } } } }
}

test("author grants use verified administrator and stored profile names, and clients cannot manage them", async () => {
    const token = "r".repeat(43), csrf = await auth_hash(`csrf\n${token}`), env = fixture()
    const original = env.DB!, lookups: string[] = []
    env.DB = { ...original, prepare(query: string) {
        if (!query.startsWith("SELECT name FROM auth_users")) return original.prepare(query)
        return { bind(email: string) { lookups.push(email); return { async first() { return email === "reader@external.com" ? { name: "Stored Reader" } : null } } } }
    } } as never
    const post = (body: unknown) => new Request("https://example.com/api/_/editor", { method: "POST", headers: { cookie: `__Host-jazu_session=${token}`, origin: "https://example.com", "x-jazu-work": "1", "x-jazu-csrf": csrf, "content-type": "application/json" }, body: JSON.stringify(body) })
    const command = { action: "members", target: "research", kind: "note", project: "lesson", lang: "en", administrator: { email: "forged@example.com" }, people: [{ email: "reader@external.com", name: "Forged" }], members: [{ email: "owner@example.com", write: true }, { email: "reader@external.com", name: "Forged", write: false }] }
    const commands: any[] = []
    const upstream: typeof fetch = async request => { commands.push(await (request as Request).json()); return Response.json({ data: {} }) }
    assert.equal((await editor_route(post(command), fixture(false), upstream)).status, 404)
    assert.equal(commands.length, 0)
    assert.equal((await editor_route(post(command), env, upstream)).status, 200)
    const seen = commands[0]
    assert.deepEqual(seen.administrator, { email: "owner@example.com", name: "Owner" })
    assert.deepEqual(seen.people, [{ email: "owner@example.com", name: "" }, { email: "reader@external.com", name: "Stored Reader" }])
    assert.deepEqual(lookups, ["owner@example.com", "reader@external.com"])
    assert.equal(seen.actor, undefined)
})
test("editor BFF requires owner and CSRF and signs bounded commands without forwarding browser credentials", async () => {
    const token = "r".repeat(43), csrf = await auth_hash(`csrf\n${token}`), env = fixture()
    const post = (body: unknown = { action: "read", path: "/", lang: "en" }) => new Request("https://example.com/api/_/editor", { method: "POST", headers: { cookie: `__Host-jazu_session=${token}`, origin: "https://example.com", "x-jazu-work": "1", "x-jazu-csrf": csrf, "content-type": "application/json" }, body: JSON.stringify(body) })
    let calls = 0
    const upstream: typeof fetch = async input => {
        const request = input as Request; calls++
        assert.equal(request.url, "https://editor.example.com/editor")
        assert.equal(request.headers.get("cookie"), null)
        assert.equal(request.headers.get("authorization"), null)
        assert.equal(request.headers.get("x-jazu-client"), "editor-owner")
        assert(await verify_origin(request, env.ORIGIN_HMAC_SECRET!, new Map()))
        return Response.json({ data: { editable: true } })
    }
    assert.equal((await editor_route(post(), fixture(false), upstream)).status, 404)
    assert.equal((await editor_route(post(), fixture(true, true), upstream)).status, 404)
    assert.equal((await editor_route(post({ action: "preview", path: "/", lang: "en", blocks: [] }), fixture(false), upstream)).status, 404)
    const forged = post(); forged.headers.delete("x-jazu-csrf")
    assert.equal((await editor_route(forged, env, upstream)).status, 403)
    assert.equal((await editor_route(post({ payload: "x".repeat(524288) }), env, upstream)).status, 413)
    assert.equal((await editor_route(post(), { ...env, PERSONAL_ORIGIN: "http://untrusted.example.com" }, upstream)).status, 503)
    const managed = { ...env, NODE_ACCESS: JSON.stringify({ pc: { owners: ["other@example.com"], projects: { study: { root: "/shared/study", owners: ["other@example.com"] } } } }) }
    assert.equal((await editor_route(post({ action: "read", target: "project", project: "study", path: "/projects/study", lang: "en" }), managed, upstream)).status, 404)
    const result = await editor_route(post(), env, upstream)
    assert.equal(result.status, 200); assert.equal(result.headers.get("cache-control"), "no-store"); assert.equal(calls, 1)
})

test("signed-in collaborators reach only research commands, named by the session and signed as collaborators", async () => {
    const token = "r".repeat(43), csrf = await auth_hash(`csrf\n${token}`), env = fixture(false)
    const post = (body: unknown) => new Request("https://example.com/api/_/editor", { method: "POST", headers: { cookie: `__Host-jazu_session=${token}`, origin: "https://example.com", "x-jazu-work": "1", "x-jazu-csrf": csrf, "content-type": "application/json" }, body: JSON.stringify(body) })
    const seen: { purpose: string | null, body: Record<string, unknown> }[] = []
    const upstream: typeof fetch = async input => {
        const request = input as Request
        assert(await verify_origin(request.clone(), env.ORIGIN_HMAC_SECRET!, new Map()))
        seen.push({ purpose: request.headers.get("x-jazu-client"), body: await request.json() })
        return Response.json({ data: { editable: true } })
    }
    assert.equal((await editor_route(post({ action: "read", path: "/", lang: "en" }), env, upstream)).status, 404)
    assert.equal((await editor_route(post({ action: "edit", path: "/", lang: "en", blocks: [] }), env, upstream)).status, 404)
    for (const action of ["read", "create", "edit", "files"]) assert.equal((await editor_route(post({ action, target: "project", project: "study", path: "/projects/study", lang: "en" }), env, upstream)).status, 404)
    assert.equal(seen.length, 0)
    const research = { action: "read", target: "research", project: "study", lang: "en", actor: "attacker@example.com" }
    assert.equal((await editor_route(post(research), env, upstream)).status, 200)
    assert.equal((await editor_route(post({ action: "status", operation: "x" }), env, upstream)).status, 200)
    assert.equal(seen[0].purpose, "editor-collaborator")
    assert.equal(seen[0].body.actor, "owner@example.com")
    assert.equal(seen[0].body.project, "study")
    const owner = fixture(true)
    await editor_route(post({ ...research, actor: "attacker@example.com" }), owner, async input => { const request = input as Request; seen.push({ purpose: request.headers.get("x-jazu-client"), body: await request.json() }); return Response.json({ data: {} }) })
    assert.equal(seen.at(-1)!.purpose, "editor-owner"); assert.equal(seen.at(-1)!.body.actor, undefined)
})

test("editor transport distinguishes a timed-out request from an unreachable origin", async () => {
    const token = "r".repeat(43), csrf = await auth_hash(`csrf\n${token}`)
    const request = () => new Request("https://example.com/api/_/editor", { method: "POST", headers: { cookie: `__Host-jazu_session=${token}`, origin: "https://example.com", "x-jazu-work": "1", "x-jazu-csrf": csrf, "content-type": "application/json" }, body: JSON.stringify({ action: "status", operation: "pending" }) })
    const timeout = await editor_route(request(), fixture(), async () => { throw new DOMException("deadline", "TimeoutError") })
    assert.equal(timeout.status, 504); assert.equal((await timeout.json() as any).error.code, "editor_timeout")
    const offline = await editor_route(request(), fixture(), async () => { throw new TypeError("fetch failed") })
    assert.equal(offline.status, 503); assert.equal((await offline.json() as any).error.code, "editor_offline")
})

test("private draft requests replace forged identities and grants and prohibit shared caching", async () => {
    const token = "r".repeat(43), csrf = await auth_hash(`csrf\n${token}`), env = fixture()
    const request = new Request("https://example.com/api/_/editor", { method: "POST", headers: { cookie: `__Host-jazu_session=${token}`, origin: "https://example.com", "x-jazu-work": "1", "x-jazu-csrf": csrf, "content-type": "application/json" }, body: JSON.stringify({ action: "preview", path: "/private", lang: "en", editor_user: "victim", draft_grants: ["forged"], actor: "attacker@example.com" }) })
    const seen: any[] = []
    const response = await editor_route(request, env, async input => {
        const upstream = input as Request
        assert(await verify_origin(upstream.clone(), env.ORIGIN_HMAC_SECRET!, new Map()))
        const body = await upstream.json(); seen.push(body)
        return Response.json({ data: body.action === "drafts" ? { pending: 1, projects: [], owner: true } : { payload: {} } })
    })
    assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store"); assert.equal(response.headers.get("vary"), "Cookie")
    assert.equal(seen.length, 2)
    for (const body of seen) { assert.equal(body.editor_user, "owner"); assert.equal(body.actor, undefined) }
    assert.deepEqual(seen[1].draft_grants, [])
})
