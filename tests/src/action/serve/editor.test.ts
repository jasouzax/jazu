/** Full owner login → edge BFF → signed editor → real static build on an isolated local node. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { setTimeout } from "node:timers/promises"
import { resolve_config } from "../../../../shared/config.ts"
import { cloud_serve } from "../../../../src/action/serve/cloud.ts"

test("local editor authenticates an owner, commits a nested page and hosts its real generated static build", { timeout: 180000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-editor-local-")), out = join(root, "dist")
    mkdirSync(out); mkdirSync(join(root, "content")); writeFileSync(join(out, "index.html"), "Previous website")
    const config = resolve_config({ base_url: "https://example.com", languages: { en: {} }, default_language: "en", themes: ["basic"], default_theme: "basic" })
    writeFileSync(join(root, "config.json"), JSON.stringify(config))
    writeFileSync(join(root, "content/pages.xml"), '<page path="/" name="Home"><hero name="Home"/></page><theme name="basic"><style>body { color: black; }</style></theme>')
    writeFileSync(join(root, ".gitignore"), ".server/\n.cache/\ndist*/\n")
    const git = (args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim()
    git(["init", "-b", "feat/editor-local"]); git(["config", "user.name", "Local Editor"]); git(["config", "user.email", "editor@example.test"]); git(["add", "."]); git(["commit", "-m", "fixture"])
    const identity = { subject: "host:1001", username: "local-owner", email: "local-owner@localhost", name: "Local owner" }
    let server: Awaited<ReturnType<typeof cloud_serve>> | undefined
    try {
        server = await cloud_serve(root, out, config, "127.0.0.1", 0, { editor: true, identity, verify_password: async (username, password) => username === identity.username && password === "synthetic-password" })
        const dispatch = (path: string, init?: RequestInit) => server!.miniflare.dispatchFetch(`https://localhost${path}`, init as any)
        const intent = { origin: "https://localhost", "content-type": "application/json", "x-jazu-work": "1" }
        assert.equal((await dispatch("/api/_/editor", { method: "POST", headers: intent, body: "{}" })).status, 404)
        const login = await dispatch("/api/_/auth/host", { method: "POST", headers: intent, body: JSON.stringify({ username: identity.username, password: "synthetic-password", remember: false }) })
        assert.equal(login.status, 200)
        const cookie = login.headers.get("set-cookie")!.split(";")[0]
        const session = await (await dispatch("/api/_/session", { headers: { cookie } })).json() as any
        const command = async (body: unknown) => {
            const response = await dispatch("/api/_/editor", { method: "POST", headers: { ...intent, cookie, "x-jazu-csrf": session.csrf }, body: JSON.stringify(body) })
            const data = await response.json() as any; assert.equal(response.status, 200, JSON.stringify(data)); return data.data
        }
        assert.equal((await command({ action: "read", path: "/", lang: "en" })).editable, true)
        const job = await command({ action: "create", path: "/created", lang: "en", name: "Created page", info: "Built locally", blocks: [{ tag: "hero", attrs: { name: "Created through the editor", info: "Real generated content" }, children: [], text: "" }] })
        assert(job.job)
        let completed: any
        for (let attempt = 0; attempt < 480; attempt++) {
            await setTimeout(250)
            completed = await command({ action: "status", path: "/created", lang: "en", operation: job.job })
            if (completed.state === "done" || completed.state === "failed") break
        }
        assert.equal(completed.state, "done", completed.error)
        assert.equal(git(["branch", "--show-current"]), "feat/editor-local")
        assert.equal(git(["log", "-1", "--format=%s"]), "content(/created): edited through website")
        assert.equal(git(["status", "--porcelain"]), "")
        const html = await (await dispatch("/created")).text()
        assert.match(html, /Created through the editor/); assert.match(html, /data-site-desk/)
        assert.match(readFileSync(join(out, "created/index.html"), "utf8"), /Real generated content/)
    } finally { await server?.close(); rmSync(root, { recursive: true, force: true }) }
})
