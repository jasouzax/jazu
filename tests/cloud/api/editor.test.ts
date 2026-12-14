import { test } from "node:test"
import assert from "node:assert/strict"
import { editor_route } from "../../../cloud/api/editor.ts"
import { auth_hash } from "../../../cloud/api/auth.ts"
import { verify_origin } from "../../../shared/sign.ts"
import type { worker_env } from "../../../cloud/router/index.ts"

function fixture(owner = true, locked = false): worker_env {
    return { GOOGLE_ADMIN_SUB: owner ? "owner" : "another-subject", DOMAIN: "example.com", PAGES_ORIGIN: "https://pages.example.com", PERSONAL_ORIGIN: "https://editor.example.com", ORIGIN_HMAC_SECRET: "k".repeat(40), DB: { prepare() { return { bind() { return this }, async first<T>() { return { subject: "owner", email: "owner@example.com", name: "Owner", last_seen: Date.now(), passkey_count: 2, stepup_verified: locked ? null : Date.now() } as T }, async all<T>() { return { results: [] as T[] } }, async run() {} } } } }
}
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
    const forged = post(); forged.headers.delete("x-jazu-csrf")
    assert.equal((await editor_route(forged, env, upstream)).status, 403)
    assert.equal((await editor_route(post({ payload: "x".repeat(524288) }), env, upstream)).status, 413)
    assert.equal((await editor_route(post(), { ...env, PERSONAL_ORIGIN: "http://untrusted.example.com" }, upstream)).status, 503)
    const result = await editor_route(post(), env, upstream)
    assert.equal(result.status, 200); assert.equal(result.headers.get("cache-control"), "no-store"); assert.equal(calls, 1)
})
