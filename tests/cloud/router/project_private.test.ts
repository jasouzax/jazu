/** Private projects: members read them through the Worker and Editor node; everyone else sees a missing page. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import router from "../../../cloud/router/index.ts"
import { private_project_route } from "../../../cloud/router/project_private.ts"
import { editor_transport } from "../../../src/server/editor/http.ts"
import { Editor } from "../../../src/server/editor/index.ts"
import { project_member } from "../../../shared/content/project_access.ts"
import { sign_origin } from "../../../shared/sign.ts"
import type { worker_env } from "../../../cloud/router/index.ts"

const secret = "k".repeat(40), token = "r".repeat(43)
function env(email: string, subject: string): worker_env {
    const row = { subject, email, name: "Person", picture: null, last_seen: Date.now(), local_credential: "v1", owner_subject: "owner", passkey_count: subject === "owner" ? 2 : 0, stepup_verified: subject === "owner" ? Date.now() : 0, version: "v1" }
    return { GOOGLE_ADMIN_SUB: "owner", DOMAIN: "example.com", PAGES_ORIGIN: "https://pages.example.com", PERSONAL_ORIGIN: "https://editor.example.com", ORIGIN_HMAC_SECRET: secret,
        DB: { prepare: () => ({ all: async () => ({ results: [] }), bind: () => ({ first: async () => row, run: async () => ({}) }) }) } } as unknown as worker_env
}

test("an address matches only the kind of sign-in that proves it", () => {
    assert(project_member("a@gmail.com, eva@example.com", { email: "A@gmail.com", account: false }, "example.com"))
    assert(project_member("eva@example.com", { email: "eva@example.com", account: true }, "example.com"))
    assert(!project_member("eva@example.com", { email: "eva@example.com", account: false }, "example.com"))
    assert(!project_member("a@gmail.com", { email: "a@gmail.com", account: true }, "example.com"))
    assert(!project_member("a@gmail.com", { email: "b@gmail.com", account: false }, "example.com"))
})

test("only members and the owner receive a private project", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-private-"))
    mkdirSync(join(root, "content"))
    writeFileSync(join(root, "config.json"), JSON.stringify({ base_url: "https://example.com", languages: { en: {} } }))
    writeFileSync(join(root, "content", "site.xml"), `<page path="/" name="Home"><hero name="Home"/></page>
<project id="secret" name="Secret &lt;plan&gt;" date="2026-01-02" private="true" collaborators="friend@gmail.com"><research><point name="Aim"><p>Classified words</p></point></research></project>
<project id="managed-secret" name="Managed secret" date="2026-01-02" private="true" collaborators="stranger@gmail.com"><research><point name="Aim"><p>Managed classified words</p></point></research></project>
<project id="open" name="Open" date="2026-01-02" collaborators="friend@gmail.com"><research/></project>
<note id="tutorial" name="Tutorial"><note id="secret" name="Private note" private="true" admin="boss@example.com" members="{&quot;boss@example.com&quot;:&quot;rw&quot;,&quot;friend@gmail.com&quot;:&quot;r&quot;}"><research kind="note"><p>Private tutorial text</p></research></note></note>
`)
    execFileSync("git", ["-C", root, "init", "-q", "-b", "feat/fixture"])
    const editor = new Editor(root, async () => {}), seen = new Map<string, number>()
    const server = createServer(async (request, response) => {
        const result = await editor_transport(request, editor, secret, seen, { "managed-secret": {} })
        response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(await result.text())
    })
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
    const node = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    const get = (path: string, who: worker_env | null, signed_in = true) => private_project_route(new Request(`https://example.com${path}`, signed_in ? { headers: { cookie: `__Host-jazu_session=${token}` } } : {}),
        { ...who!, PERSONAL_ORIGIN: node })
    try {
        const member = env("friend@gmail.com", "google-friend")
        const page = await get("/projects/secret", member)
        assert.equal(page?.status, 200)
        assert.equal(page.headers.get("cache-control"), "private, no-store")
        const html = await page.text()
        assert.match(html, /Classified words/)
        assert.match(html, /<title>Secret &lt;plan&gt;<\/title>/)
        assert.doesNotMatch(html, /friend@gmail\.com/)
        assert.equal((await get("/projects/secret", env("boss@gmail.com", "owner")))?.status, 200)
        assert.equal(await get("/projects/secret", env("stranger@gmail.com", "google-stranger")), null)
        assert.equal(await get("/projects/secret", member, false), null)
        assert.equal(await get("/projects/open", member), null)
        assert.equal(await get("/projects/missing", member), null)
        assert.equal(await get("/projects/secret/files", member), null)
        const note = await get("/notes/tutorial/secret", member)
        assert.equal(note?.status, 200)
        assert.match(await note!.text(), /Private tutorial text/)
        assert.equal(await get("/notes/tutorial/secret", env("stranger@gmail.com", "google-stranger")), null)
        assert.equal(await get("/notes/tutorial/secret", member, false), null)
        const list = { target: "project" as const, action: "list" as const, path: "/projects", lang: "en" }
        assert.deepEqual(await editor.command(list), { projects: [{ id: "managed-secret", name: "Managed secret" }, { id: "secret", name: "Secret <plan>" }] })
        await assert.rejects(editor.command({ ...list, actor: "friend@gmail.com" }))
        const list_body = JSON.stringify({ ...list, editor_user: "owner" }), list_target = new URL("/editor", node)
        const list_headers = await sign_origin(new Request(list_target, { method: "POST", body: list_body }), secret, "editor-owner")
        const listed = await fetch(list_target, { method: "POST", headers: list_headers, body: list_body })
        assert.deepEqual(await listed.json(), { data: { projects: [{ id: "secret", name: "Secret <plan>" }] } })

        const managed = (who: worker_env, rights = "r", passkeys = 0): worker_env => ({ ...who,
            NODE_ACCESS: JSON.stringify({ pc: { projects: { "managed-secret": { root: "/shared/secret", owners: ["resource-owner"], members: { "google-friend": rights }, passkeys } } } }),
            NODE_ORIGINS: JSON.stringify({ pc: node }), PERSONAL_ORIGIN: "https://wrong-node.example.com" })
        const granted = await get("/projects/managed-secret", managed(member))
        assert.equal(granted?.status, 200)
        assert.match(await granted!.text(), /Managed classified words/)
        assert.equal(await get("/projects/managed-secret", managed(env("stranger@gmail.com", "google-stranger"))), null)
        assert.equal(await get("/projects/managed-secret", managed(env("boss@gmail.com", "owner"))), null)
        assert.equal(await get("/projects/managed-secret", managed(member, "w")), null)
        assert.equal(await get("/projects/managed-secret", managed(member, "r", 1)), null)
        const outage_calls: string[] = []
        assert.equal(await private_project_route(new Request("https://example.com/projects/managed-secret", { headers: { cookie: `__Host-jazu_session=${token}` } }), managed(member), async request => {
            outage_calls.push(request.url); return new Response(null, { status: 503 })
        }), null)
        assert.deepEqual(outage_calls, [`${node}/editor`])
        const signed_view = async (resource: unknown) => {
            const body = JSON.stringify({ action: "view", target: "project", project: "managed-secret", path: "/projects/managed-secret", lang: "en", editor_user: "google-friend", resource })
            const target = new URL("/editor", node), headers = await sign_origin(new Request(target, { method: "POST", body }), secret, "editor-resource")
            return fetch(target, { method: "POST", headers, body })
        }
        assert.equal((await signed_view({ project: "managed-secret", subject: "another-user", read: true, write: false })).status, 403)
        assert.equal((await signed_view({ project: "managed-secret", subject: "google-friend", read: false, write: true })).status, 403)
        assert.equal((await signed_view({ project: "secret", subject: "google-friend", read: true, write: false })).status, 403)

        // Through the whole Worker: the static host has no such page, and only a member gets more than its 404.
        const real = globalThis.fetch
        globalThis.fetch = (input, init) => (input instanceof Request ? input.url : String(input)).startsWith("https://pages.example.com") ? Promise.resolve(new Response("missing page", { status: 404 })) : real(input, init)
        try {
            const visit = (who: worker_env) => router.fetch(new Request("https://example.com/projects/secret", { headers: { cookie: `__Host-jazu_session=${token}` } }), { ...who, PERSONAL_ORIGIN: node }, { waitUntil() {}, passThroughOnException() {} } as never)
            assert.match(await (await visit(member)).text(), /Classified words/)
            const refused = await visit(env("stranger@gmail.com", "google-stranger"))
            assert.deepEqual([refused.status, await refused.text()], [404, "missing page"])
        } finally { globalThis.fetch = real }
    } finally { server.close(); server.closeAllConnections(); rmSync(root, { recursive: true, force: true }) }
})
