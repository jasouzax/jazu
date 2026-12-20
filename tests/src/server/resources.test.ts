import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile, mkdir, symlink, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { once } from "node:events"
import { project_files } from "../../../src/server/resources.ts"
import { personal_server } from "../../../src/server/repo/index.ts"
import { sign_origin } from "../../../shared/sign.ts"
import { resource_fixture } from "../../helpers/resources.ts"
import { resources_route } from "../../../cloud/api/resources.ts"
import { repository_route } from "../../../cloud/repo/front.ts"
import { createServer } from "node:http"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { load_server_config } from "../../../src/server/config/repositories.ts"
import { sync_repository } from "../../../src/server/repo/git/hooks.ts"
import { resource_catalog } from "../../../cloud/api/resource_policy.ts"
test("project paths and both rename/copy endpoints remain confined, including symlinks", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jazu-project-access-")),
        root = join(dir, "project"),
        outside = join(dir, "private")
    await mkdir(root)
    await mkdir(outside)
    await writeFile(join(root, "a.txt"), "project")
    await writeFile(join(outside, "secret.txt"), "secret")
    try {
        const share = { root, owners: [] },
            read = { read: true, write: false, execute: false },
            write = { ...read, write: true }
        assert.equal(((await project_files(share, read, { op: "stat", path: "/a.txt" })) as any).stat.writable, false)
        assert.equal(
            ((await project_files(share, read, { op: "read", path: "/a.txt", offset: 0, length: 20 })) as any).data,
            Buffer.from("project").toString("base64")
        )
        await assert.rejects(project_files(share, read, { op: "write", path: "/a.txt", offset: 0, data: "" }), {
            code: "EACCES"
        })
        await assert.rejects(
            project_files(share, write, { op: "rename", path: "/a.txt", to: "/../private/secret.txt" }),
            { code: "EACCES" }
        )
        await assert.rejects(project_files(share, write, { op: "copy", path: "/a.txt", to: "/../../elsewhere" }), {
            code: "EACCES"
        })
        await assert.rejects(project_files(share, write, { op: "remove", path: "/", recursive: true }), {
            code: "EACCES"
        })
        await symlink(outside, join(root, "escape"), process.platform === "win32" ? "junction" : "dir")
        await assert.rejects(
            project_files(share, read, { op: "read", path: "/escape/secret.txt", offset: 0, length: 20 }),
            { code: "EACCES" }
        )
        await project_files(share, write, { op: "write", path: "/new.txt", offset: 0, data: "bmV3", truncate: true })
        assert.equal(await readFile(join(root, "new.txt"), "utf8"), "new")
    } finally {
        await rm(dir, { recursive: true, force: true })
    }
})
test("signed transport runs only fixed approved actions and rejects replays and edited signatures", async () => {
    const root = await mkdtemp(join(tmpdir(), "jazu-approved-action-")),
        secret = "test-project-resource-secret-123456789",
        server = personal_server({
            secret,
            repositories: {},
            port: 0,
            host: "127.0.0.1",
            projects: {
                calc: {
                    root,
                    owners: [],
                    actions: {
                        test: {
                            command: process.execPath,
                            args: [
                                "-e",
                                "console.log('approved');console.log(process.env.ORIGIN_HMAC_SECRET || 'clean')"
                            ]
                        }
                    }
                }
            }
        })
    await once(server, "listening")
    const url = `http://127.0.0.1:${(server.address() as any).port}/resource`
    try {
        const body = JSON.stringify({
                project: "calc",
                operation: "run",
                rights: { read: false, write: false, execute: true },
                request: { action: "test", command: "unapproved", args: ["ignored"] }
            }),
            headers = await sign_origin(new Request(url, { method: "POST", body }), secret, "resource")
        headers.set("content-type", "application/json")
        const result = await fetch(url, { method: "POST", body, headers })
        assert.equal(result.status, 200)
        assert.match(((await result.json()) as any).result.stdout, /approved\r?\nclean/)
        assert.equal((await fetch(url, { method: "POST", body, headers })).status, 401)
        assert.equal(
            (await fetch(url, { method: "POST", body: body.replace('"test"', '"shell"'), headers })).status,
            401
        )
    } finally {
        await new Promise<void>((done) => server.close(() => done()))
        server.closeAllConnections()
        await rm(root, { recursive: true, force: true })
    }
})

test(
    "project Git tokens clone and push review branches through the real Worker and native policy",
    { timeout: 120000 },
    async () => {
        const f = await resource_fixture(),
            root = await mkdtemp(join(tmpdir(), "jazu-resource-git-")),
            seed = join(root, "seed"),
            file = join(root, "server.json")
        const git = async (cwd: string, ...args: string[]) =>
            (
                await promisify(execFile)(
                    "git",
                    ["-c", "user.name=Test", "-c", "user.email=t@example.test", "-C", cwd, ...args],
                    {
                        windowsHide: true,
                        timeout: 30000,
                        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1" }
                    }
                )
            ).stdout.trim()
        let native: ReturnType<typeof personal_server> | undefined, edge: ReturnType<typeof createServer> | undefined
        let phase = "seed",
            failure: unknown
        try {
            await mkdir(seed)
            await git(seed, "init", "-b", "master")
            await writeFile(join(seed, "readme.txt"), "original")
            await git(seed, "add", ".")
            await git(seed, "commit", "-m", "initial")
            await writeFile(
                file,
                JSON.stringify({
                    site: { project: "jazu", dir: seed, branch: "master" },
                    projects: { calc: { visibility: "public", active: true } }
                })
            )
            const config = load_server_config(file),
                bare = config.projects.calc.path
            await mkdir(config.repos_dir, { recursive: true })
            await git(root, "clone", "--bare", seed, bare)
            sync_repository(config, "calc")
            native = personal_server({
                secret: f.env.ORIGIN_HMAC_SECRET!,
                repositories: {},
                config,
                port: 0,
                host: "127.0.0.1",
                projects: { calc: { root: seed, owners: [] } }
            })
            await once(native, "listening")
            f.env.NODE_ORIGINS = JSON.stringify({ pc: `http://127.0.0.1:${(native.address() as any).port}` })
            const token = (await (
                await resources_route(await f.request("/api/_/resources/projects/pc/calc/token", "john", {}), f.env)
            ).json()) as any
            const authorization = `Basic ${Buffer.from(token.username + ":" + token.token).toString("base64")}`
            edge = createServer(async (input, output) => {
                const headers = new Headers()
                for (const [key, value] of Object.entries(input.headers))
                    if (typeof value === "string") headers.set(key, value)
                const request = new Request(`http://${input.headers.host}${input.url}`, {
                    method: input.method,
                    headers,
                    ...(input.method === "POST" ? { body: input as any, duplex: "half" } : {})
                } as RequestInit)
                const response = await repository_route(
                    request,
                    { ...f.env, DOMAIN: "example.com", PAGES_ORIGIN: "https://pages.example.com" } as any,
                    ["calc"]
                )
                output.writeHead(response.status, Object.fromEntries(response.headers))
                output.end(new Uint8Array(await response.arrayBuffer()))
            })
            edge.listen(0, "127.0.0.1")
            await once(edge, "listening")
            const origin = `http://127.0.0.1:${(edge.address() as any).port}`,
                clone = join(root, "clone")
            assert.equal((await fetch(origin + "/calc/info/refs?service=git-upload-pack")).status, 401)
            phase = "authenticated clone"
            await git(root, "-c", `http.extraHeader=Authorization: ${authorization}`, "clone", origin + "/calc", clone)
            phase = "review commit"
            await writeFile(join(clone, "readme.txt"), "edited")
            await git(clone, "add", ".")
            await git(clone, "commit", "-m", "review change")
            phase = "protected branch"
            await assert.rejects(
                git(clone, "-c", `http.extraHeader=Authorization: ${authorization}`, "push", "origin", "master"),
                /only owners/
            )
            phase = "review branch"
            await git(
                clone,
                "-c",
                `http.extraHeader=Authorization: ${authorization}`,
                "push",
                "origin",
                "HEAD:refs/heads/review"
            )
            assert.equal(await git(bare, "show", "review:readme.txt"), "edited")
            const resource = (await resource_catalog(f.env)).resources.find((resource) => resource.project === "calc")!
            await resources_route(
                await f.request(
                    "/api/_/resources/projects/pc/calc/access",
                    "eva",
                    {
                        policy: { owners: ["eva@example.com"], members: {} },
                        revision: 0,
                        base_revision: resource.base_revision
                    },
                    "PUT"
                ),
                f.env
            )
            assert.equal(
                (await fetch(origin + "/calc/info/refs?service=git-upload-pack", { headers: { authorization } }))
                    .status,
                401
            )
        } catch (error) {
            failure = error
            console.error("Project Git phase:", phase, (error as any)?.stderr ?? (error as any)?.code ?? error)
            throw error
        } finally {
            for (const server of [edge, native])
                if (server)
                    await new Promise<void>((done) => {
                        server.close(() => done())
                        server.closeAllConnections()
                    })
            f.db.close()
            try {
                await rm(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 100 })
            } catch (error) {
                if (!failure) throw error
            }
        }
    }
)
