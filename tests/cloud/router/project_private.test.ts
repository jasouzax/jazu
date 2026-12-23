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
import type { worker_env } from "../../../cloud/router/index.ts"

const secret = "k".repeat(40), token = "r".repeat(43)
function env(email: string, subject: string): worker_env {
    const row = { subject, email, name: "Person", picture: null, last_seen: Date.now(), local_credential: "v1", owner_subject: "someone-else", passkey_count: 0, stepup_verified: 0, version: "v1" }
    return { GOOGLE_ADMIN_SUB: "owner", DOMAIN: "example.com", PAGES_ORIGIN: "https://pages.example.com", PERSONAL_ORIGIN: "https://editor.example.com", ORIGIN_HMAC_SECRET: secret,
        DB: { prepare: () => ({ bind: () => ({ first: async () => row, run: async () => ({}) }) }) } } as unknown as worker_env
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
<project id="open" name="Open" date="2026-01-02" collaborators="friend@gmail.com"><research/></project>
`)
    execFileSync("git", ["-C", root, "init", "-q", "-b", "feat/fixture"])
    const editor = new Editor(root, async () => {}), seen = new Map<string, number>()
    const server = createServer(async (request, response) => {
        const result = await editor_transport(request, editor, secret, seen)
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
        assert.equal((await get("/projects/secret", env("boss@gmail.com", "owner")))?.status ?? 200, 200)
        assert.equal(await get("/projects/secret", env("stranger@gmail.com", "google-stranger")), null)
        assert.equal(await get("/projects/secret", member, false), null)
        assert.equal(await get("/projects/open", member), null)
        assert.equal(await get("/projects/missing", member), null)
        assert.equal(await get("/projects/secret/files", member), null)
        const list = { target: "project" as const, action: "list" as const, path: "/projects", lang: "en" }
        assert.deepEqual(await editor.command(list), { projects: [{ id: "secret", name: "Secret <plan>" }] })
        await assert.rejects(editor.command({ ...list, actor: "friend@gmail.com" }))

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
