/** Full owner login → edge BFF → signed editor → real static build on an isolated local node. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { setTimeout } from "node:timers/promises"
import { resolve_config } from "../../../../shared/config.ts"
import { cloud_serve } from "../../../../src/action/serve/cloud.ts"
import type { Editor_Research } from "../../../../shared/content/editor.ts"

test("local Worker keeps cold builds and repeated targeted Overview saves responsive and publishes real output", { timeout: 180000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-editor-local-")), out = join(root, "dist")
    const helper = join(process.cwd(), ".cache/serve/pty_win.exe")
    if (process.platform === "win32" && existsSync(helper)) { mkdirSync(join(root, ".cache/serve"), { recursive: true }); copyFileSync(helper, join(root, ".cache/serve/pty_win.exe")) }
    mkdirSync(out); mkdirSync(join(root, "content")); writeFileSync(join(out, "index.html"), "Previous website")
    const config = resolve_config({ base_url: "https://example.com", languages: { en: {} }, default_language: "en", themes: ["basic"], default_theme: "basic" })
    writeFileSync(join(root, "config.json"), JSON.stringify(config))
    writeFileSync(join(root, "content/pages.xml"), '<page path="/" name="Home"><hero name="Home"/></page><theme name="basic"><style>body { color: black; }</style></theme>')
    writeFileSync(join(root, "content/projects.xml"), '<project id="study" name="Study" date="2026"><research><point name="Introduction"><p>Original Overview</p><equ>x^2</equ><table><tr><td>Value</td></tr></table></point></research></project>')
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
        const timings: number[] = []
        const command = async (body: unknown) => {
            const started = performance.now()
            const response = await dispatch("/api/_/editor", { method: "POST", headers: { ...intent, cookie, "x-jazu-csrf": session.csrf }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) })
            timings.push(performance.now() - started)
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
        assert.equal(completed.result.build.mode, "full", "the unbuilt fixture exercises a cold-cache build")
        assert.equal(git(["branch", "--show-current"]), "feat/editor-local")
        assert.equal(git(["log", "-1", "--format=%s"]), "content(/created): edited through website")
        assert.equal(git(["status", "--porcelain"]), "")
        const html = await (await dispatch("/created")).text()
        assert.match(html, /Created through the editor/); assert.match(html, /data-site-desk/)
        assert.match(readFileSync(join(out, "created/index.html"), "utf8"), /Real generated content/)
        for (const value of ["Overview saved through HTTP", "Overview saved again through HTTP"]) {
            const research = await command({ action: "read", target: "research", project: "study", path: "/", lang: "en" }) as Editor_Research
            const blocks = research.blocks!
            blocks[0].children[0].text = value; blocks[0].children[0].parts = undefined
            const operation = await command({ action: "edit", target: "research", project: "study", path: "/", lang: "en", revision: research.revision, blocks })
            assert(operation.job)
            for (let attempt = 0; attempt < 480; attempt++) {
                await setTimeout(250)
                completed = await command({ action: "status", target: "research", project: "study", path: "/", lang: "en", operation: operation.job })
                if (completed.state === "done" || completed.state === "failed") break
            }
            assert.equal(completed.state, "done", completed.error)
            assert.deepEqual(completed.result.build.source, "content/projects.xml")
            assert.equal(completed.result.build.mode, "file", completed.result.build.fallback)
            assert.match(readFileSync(join(root, "content/projects.xml"), "utf8"), new RegExp(value))
            assert.equal(git(["show", "--format=", "--name-only", "HEAD"]), "content/projects.xml")
            assert.equal(git(["status", "--porcelain"]), "")
        }
        const project = { target: "project", project: "new-codebase", path: "/projects/new-codebase", lang: "en" }
        const creation = await command({ ...project, action: "create", name: "New codebase", info: "Created with its own repository", blocks: [] })
        for (let attempt = 0; attempt < 480; attempt++) {
            await setTimeout(250)
            completed = await command({ ...project, action: "status", operation: creation.job })
            if (["done", "failed"].includes(completed.state)) break
        }
        assert.equal(completed.state, "done", completed.error)
        assert.match(await (await dispatch("/projects/new-codebase")).text(), /New codebase/)
        const workspace = await command({ ...project, action: "read" })
        assert.equal(workspace.branch, "main"); assert(workspace.host_path)
        const missing = await dispatch("/api/_/editor", { method: "POST", headers: { ...intent, cookie, "x-jazu-csrf": session.csrf }, body: JSON.stringify({ ...project, action: "files", request: { op: "stat", path: "/.jazu-desktop.json" } }) })
        assert.equal(missing.status, 409); assert.equal((await missing.json() as any).error.code, "ENOENT")
        const payload = Buffer.alloc(256 * 1024, "a").toString("base64")
        await command({ ...project, action: "files", request: { op: "write", path: "/example.txt", offset: 0, truncate: true, data: payload } })
        const changed = await command({ ...project, action: "read" })
        assert.match(changed.changes, /example.txt/)
        const commit = await command({ ...project, action: "edit", revision: changed.revision, git: { action: "commit", value: "feat: write project file" } })
        for (let attempt = 0; attempt < 120; attempt++) {
            await setTimeout(250)
            completed = await command({ ...project, action: "status", operation: commit.job })
            if (["done", "failed"].includes(completed.state)) break
        }
        assert.equal(completed.state, "done", completed.error)
        assert.equal((await command({ ...project, action: "read" })).commits[0].subject, "feat: write project file")
        assert.equal(git(["branch", "--show-current"]), "feat/editor-local")
        assert.equal(git(["status", "--porcelain"]), "")
        assert(Math.max(...timings) < 5000, `editor request blocked for ${Math.round(Math.max(...timings))}ms`)
    } finally { await server?.close(); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})
