/** Independent CMS codebases. Native Git and confined file access never target the website checkout.
 * A private marker distinguishes CMS repositories from existing operator projects; creation owns only a fresh directory.
 */
import { existsSync, mkdirSync, realpathSync, lstatSync, readFileSync, writeFileSync, renameSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { valid_subdomain_id } from "../../../shared/content/ids.ts"
import { confine } from "../../../shared/host/fs.ts"
import { scoped_fs } from "../../../shared/host/scoped_fs.ts"
import type { Project_Git_Command, Project_Workspace } from "../../../shared/content/editor.ts"
import type { Fs_Request, Fs_Result } from "../../../shared/protocol/wire.ts"

const execute = promisify(execFile)
export class Project_Codebases {
    root: string
    local_host: boolean
    constructor(root: string, local_host = false) { this.root = resolve(root); this.local_host = local_host }
    directory(id: string): string {
        if (!valid_subdomain_id(id)) throw new Error("Invalid project ID")
        return join(this.root, id)
    }
    async git(directory: string, args: string[]): Promise<string> {
        try { return (await execute("git", ["-C", directory, ...args], { encoding: "utf8", windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024 })).stdout.trimEnd() }
        catch (error) { throw new Error((error as { stderr?: string }).stderr?.trim() || "Project Git operation failed") }
    }
    async locate(id: string, user?: string): Promise<string> {
        const directory = this.directory(id)
        if (!existsSync(join(this.root, `${id}.json`))) throw new Error("This project has no CMS codebase")
        const marker = JSON.parse(readFileSync(join(this.root, `${id}.json`), "utf8"))
        if (marker.draft_owner && marker.draft_owner !== user) throw new Error("This project has no CMS codebase")
        await confine(realpathSync(this.root), directory)
        if (!existsSync(join(directory, ".git")) || !lstatSync(join(directory, ".git")).isDirectory()) throw new Error("Project repository is unavailable")
        if (realpathSync(join(directory, ".git")) !== join(realpathSync(directory), ".git")) throw new Error("Project Git directory must remain inside its codebase")
        return directory
    }
    async create(id: string, name: string, info: string, author: { name: string, email: string }, publish: () => Promise<unknown>, retain = () => false, draft_owner?: string): Promise<unknown> {
        const directory = this.directory(id)
        mkdirSync(this.root, { recursive: true })
        await confine(realpathSync(this.root), directory)
        if (existsSync(join(this.root, `${id}.json`))) {
            if (draft_owner && JSON.parse(readFileSync(join(this.root, `${id}.json`), "utf8")).draft_owner === draft_owner) { await this.locate(id, draft_owner); return publish() }
            throw new Error("Project codebase already exists")
        }
        mkdirSync(directory)
        let published = false, initial = ""
        try {
            await this.git(directory, ["init", "--initial-branch=main", "--template="])
            await this.git(directory, ["config", "user.name", author.name])
            await this.git(directory, ["config", "user.email", author.email])
            writeFileSync(join(directory, "README.md"), `# ${name}\n\n${info.trim()}\n`)
            writeFileSync(join(directory, ".gitignore"), "node_modules/\n.env\n.env.*\n!.env.example\n")
            if (!draft_owner) {
                await this.git(directory, ["add", "--", "README.md", ".gitignore"])
                await this.git(directory, ["commit", "-m", "chore: initialize project"])
                initial = await this.git(directory, ["rev-parse", "HEAD"])
            }
            // The marker is ready before publication so Files can resolve the newly published route immediately.
            writeFileSync(join(this.root, `${id}.json`), JSON.stringify({ id, ...(draft_owner ? { draft_owner } : {}) }) + "\n", { flag: "wx", mode: 0o600 })
            const result = await publish(); published = true
            return result
        } catch (error) {
            if (!published && !draft_owner && !retain()) {
                // Refuse recursive cleanup if an outside writer changed or populated the fresh codebase.
                const clean = await this.git(directory, ["status", "--porcelain"]).then(async value => !value && !!initial && initial === await this.git(directory, ["rev-parse", "HEAD"]), () => false)
                if (clean && realpathSync(directory) === directory) rmSync(directory, { recursive: true })
                rmSync(join(this.root, `${id}.json`), { force: true })
            }
            throw error
        }
    }
    async files(id: string, request: Fs_Request, user?: string): Promise<Fs_Result> {
        const directory = await this.locate(id, user)
        if (!request || typeof request !== "object") throw new Error("File request required")
        // Git internals are changed only through the serialized Git operations, not the editor's file API.
        for (const path of [request.path, ...("to" in request ? [request.to] : [])]) if (typeof path !== "string" || path.toLowerCase().split("/").includes(".git") && !["stat", "list", "read"].includes(request.op)) throw new Error("Use Versions to change Git metadata")
        if (request.path === "/" && ["remove", "rename", "copy"].includes(request.op)) throw new Error("The project root cannot be moved or removed")
        return scoped_fs(directory, { read: true, write: true }, request)
    }
    async read(id: string, user?: string): Promise<Project_Workspace> {
        const directory = await this.locate(id, user)
        const branch = await this.git(directory, ["branch", "--show-current"])
        const [branches, tags, changes, revision, log] = await Promise.all([
            this.git(directory, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]), this.git(directory, ["tag", "--list"]),
            this.git(directory, ["status", "--short"]), this.git(directory, ["rev-parse", "--verify", "HEAD"]).catch(() => "unborn"),
            this.git(directory, ["log", "--topo-order", "-100", "--format=%H%x00%P%x00%ct%x00%an%x00%ae%x00%s%x00"]).catch(async error => { if (await this.git(directory, ["rev-parse", "--verify", "HEAD"]).catch(() => "") === "") return ""; throw error }),
        ])
        const fields = log.split("\0"), commits: Project_Workspace["commits"] = []
        for (let index = 0; index + 5 < fields.length; index += 6) commits.push({ id: fields[index].trim(), parents: fields[index + 1].split(" ").filter(Boolean), timestamp: Number(fields[index + 2]), author: { name: fields[index + 3], email: fields[index + 4] }, subject: fields[index + 5] })
        return { project: id, path: `/srv/projects/${id}`, ...(this.local_host ? { host_path: directory.replaceAll("\\", "/").replace(/^([A-Za-z]:)/, "/$1") } : {}), branch, branches: branches.split("\n").filter(Boolean), tags: tags.split("\n").filter(Boolean), changes, revision: `${branch}:${revision}`, commits }
    }
    async change(id: string, input: Project_Git_Command, expected?: string, user?: string): Promise<Project_Workspace> {
        const directory = await this.locate(id, user)
        if (!input || typeof input.value !== "string" || !input.value.trim() || input.value.length > 4096 || /[\0\r]/.test(input.value)) throw new Error("A Git message or name is required")
        const branch = await this.git(directory, ["branch", "--show-current"]), head = await this.git(directory, ["rev-parse", "--verify", "HEAD"]).catch(() => "unborn")
        if (expected !== `${branch}:${head}`) throw new Error("Repository changed; refresh Versions before retrying")
        const value = input.value.trim()
        if (input.action !== "commit") {
            if (value.startsWith("-") || value.includes("\n")) throw new Error("Invalid Git name")
            await this.git(directory, ["check-ref-format", `refs/heads/${value}`]).catch(() => { throw new Error("Invalid Git branch or tag name") })
        }
        switch (input.action) {
            case "commit":
                await this.git(directory, ["add", "--all"])
                await this.git(directory, ["commit", "-m", value]); break
            case "branch": await this.git(directory, ["switch", "-c", value]); break
            case "checkout": await this.git(directory, ["switch", "--", value]); break
            case "merge": await this.git(directory, ["merge", "--no-edit", "--", value]); break
            case "tag": await this.git(directory, ["tag", "--", value]); break
            case "delete_branch": await this.git(directory, ["branch", "-d", "--", value]); break
            default: throw new Error("Unknown project Git operation")
        }
        return this.read(id, user)
    }
    publish(id: string, user: string): void {
        const file = join(this.root, `${id}.json`)
        if (!existsSync(file)) return
        const marker = JSON.parse(readFileSync(file, "utf8"))
        if (!marker.draft_owner) return
        if (marker.draft_owner !== user) throw new Error("Project draft belongs to another editor")
        const temporary = file + ".tmp"
        writeFileSync(temporary, JSON.stringify({ id }) + "\n", { mode: 0o600 }); renameSync(temporary, file)
    }
}
