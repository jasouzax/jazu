/** CMS projects exercise real Git, confined Windows/POSIX file access and content publication rollback in disposable checkouts. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { Editor } from "../../../../src/server/editor/index.ts"
import type { Editor_Command, Project_Workspace } from "../../../../shared/content/editor.ts"

function fixture(local_host = true) {
    const root = mkdtempSync(join(tmpdir(), "jazu-cms-project-"))
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim()
    mkdirSync(join(root, "content"))
    writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} } }))
    writeFileSync(join(root, "content", "home.xml"), '<page path="/" name="Home"><hero name="Home"/></page>')
    writeFileSync(join(root, ".gitignore"), ".server/\n.cache/\n")
    git("init", "-b", "feat/cms-fixture"); git("config", "user.name", "CMS Test"); git("config", "user.email", "cms@example.invalid"); git("add", "."); git("commit", "-m", "fixture")
    const editor = new Editor(root, async () => {}, "dist", { local_host })
    const input: Editor_Command = { action: "create", target: "project", project: "sample-app", path: "/projects/sample-app", lang: "en", name: "Sample App", info: "Write code here" }
    const read = () => editor.command({ ...input, action: "read" }) as Promise<Project_Workspace>
    return { root, git, editor, input, read, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

test("project creation keeps XML private and codebases uncommitted until explicit actions", async () => {
    const f = fixture()
    try {
        const saved = await f.editor.command(f.input) as any
        assert(!existsSync(join(f.root, "content/cms-project-sample-app.xml")))
        assert.equal(f.git("log", "-1", "--format=%s"), "fixture")
        const private_workspace = await f.read()
        assert.deepEqual(private_workspace.commits, []); assert.match(private_workspace.changes, /README/)
        await assert.rejects(f.editor.command({ ...f.input, action: "read", editor_user: "another-owner" }), /no CMS codebase/)
        await f.editor.command({ action: "publish", path: "/", lang: "en", revision: saved.revision })
        const source = readFileSync(join(f.root, "content/cms-project-sample-app.xml"), "utf8")
        assert.match(source, /<project id="sample-app"/); assert.match(source, /<research\/>/); assert.doesNotMatch(source, /<page|<hero|<expertise/)
        const workspace = await f.read()
        assert.equal(workspace.branch, "main"); assert.equal(workspace.path, "/srv/projects/sample-app"); assert(workspace.host_path)
        assert.deepEqual(workspace.commits, []); assert.match(workspace.changes, /README/)
        assert.equal(f.git("branch", "--show-current"), "feat/cms-fixture")
        assert.equal(f.git("show", "--format=", "--name-only", "HEAD"), "content/cms-project-sample-app.xml")
        assert.equal(f.git("status", "--porcelain"), "")
        const restarted = new Editor(f.root, async () => {})
        const remote = await restarted.command({ ...f.input, action: "read" }) as Project_Workspace
        assert.equal(remote.host_path, undefined); assert.equal(remote.revision, workspace.revision)
        await assert.rejects(f.editor.command(f.input), /already exists/)
    } finally { f.cleanup() }
})

test("Files writes code and Versions commits, switches, merges and tags without changing the website branch", async () => {
    const f = fixture(false)
    try {
        await f.editor.command(f.input)
        const files = (request: Editor_Command["request"]) => f.editor.command({ ...f.input, action: "files", request })
        await files({ op: "mkdir", path: "/src" })
        await files({ op: "write", path: "/src/main.sh", offset: 0, truncate: true, data: Buffer.from('echo "Hello CMS"\n').toString("base64") })
        assert.match((await f.read()).changes, /src/)
        const change = async (action: NonNullable<Editor_Command["git"]>["action"], value: string, revision?: string) => f.editor.command({ ...f.input, action: "edit", revision: revision || (await f.read()).revision, git: { action, value } })
        const old = (await f.read()).revision
        await change("commit", "feat: add executable script")
        assert.equal((await f.read()).changes, "")
        await assert.rejects(change("branch", "stale", old), /changed/)
        const before_branch = (await f.read()).revision
        await change("branch", "feature/code")
        assert.equal((await f.read()).branch, "feature/code")
        await assert.rejects(change("tag", "stale-branch", before_branch), /changed/)
        await files({ op: "write", path: "/feature.txt", offset: 0, truncate: true, data: Buffer.from("Feature").toString("base64") })
        await change("commit", "feat: add feature")
        await change("checkout", "main"); await change("merge", "feature/code"); await change("tag", "v1.0"); await change("delete_branch", "feature/code")
        const result = await f.read()
        assert.equal(result.branch, "main"); assert.deepEqual(result.branches, ["main"]); assert.deepEqual(result.tags, ["v1.0"])
        assert.equal(result.commits[0].subject, "feat: add feature")
        assert.equal(f.git("branch", "--show-current"), "feat/cms-fixture")
        await assert.rejects(change("branch", "--help"), /Invalid/)
        await assert.rejects(change("checkout", "../other"), /Invalid Git/)
        await assert.rejects(files({ op: "write", path: "/../escape", offset: 0, data: "" }), /Outside/)
        await assert.rejects(files({ op: "remove", path: "/", recursive: true }), /root/)
        await assert.rejects(files({ op: "write", path: "/.git/config", offset: 0, data: "" }), /Versions/)
        assert.equal(f.git("status", "--porcelain"), "")
    } finally { f.cleanup() }
})

test("failed publication and discard retain project code while website content stays private", async () => {
    const f = fixture()
    try {
        f.editor.build = async () => { throw new Error("Build failed") }
        const saved = await f.editor.command(f.input) as any
        await assert.rejects(f.editor.command({ action: "publish", path: "/", lang: "en", revision: saved.revision }), /Build failed/)
        assert(!existsSync(join(f.root, "content/cms-project-sample-app.xml")))
        assert(existsSync(f.editor.codebases.directory("sample-app")))
        await f.editor.command({ action: "discard", path: "/", lang: "en", revision: saved.revision })
        f.editor.build = async () => {}
        await f.editor.command(f.input)
        assert.equal((await f.read()).branch, "main")
        for (const id of ["../escape", "api", "test-server", "xn--sample", "bad_id"]) await assert.rejects(f.editor.command({ ...f.input, project: id, path: `/projects/${id}` }), /Invalid/)
        await assert.rejects(f.editor.command({ ...f.input, action: "edit", actor: "client@example.invalid", git: { action: "branch", value: "client" } }), /owner/)
    } finally { f.cleanup() }
})
