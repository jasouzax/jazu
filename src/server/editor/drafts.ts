/** Persistent private source overlays, keyed by verified identity and website branch.
 * Entries keep their original bytes for publication conflict checks; saves never touch authored files or Git.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, realpathSync, rmSync } from "node:fs"
import { join, resolve, relative } from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { inside } from "../../../shared/paths.ts"
import type { Editor_Draft_Status } from "../../../shared/content/editor.ts"

export type Draft_Entry = { base: string | null, text: string | null, projects: string[], owner: boolean }
export type Draft_Set = { version: 1, branch: string, revision: string, files: Record<string, Draft_Entry> }
export class Editor_Drafts {
    root: string
    branch: string
    directory: string
    constructor(root: string, branch: string) { this.root = root; this.branch = branch; this.directory = join(root, ".server", "editor", "drafts") }
    file(user: string): string {
        if (typeof user !== "string" || !user || user.length > 512) throw new Error("Invalid editor identity")
        return join(this.directory, createHash("sha256").update(`${this.branch}\0${user}`).digest("hex") + ".json")
    }
    read(user: string): Draft_Set {
        const file = this.file(user)
        if (!existsSync(file)) return { version: 1, branch: this.branch, revision: "", files: {} }
        if (!inside(this.root, realpathSync(file))) throw new Error("Unsafe draft storage")
        const source = readFileSync(file, "utf8")
        if (Buffer.byteLength(source) > 16 * 1024 * 1024) throw new Error("Draft storage limit exceeded")
        const data = JSON.parse(source) as Draft_Set
        if (data.version !== 1 || data.branch !== this.branch || typeof data.revision !== "string" || !data.files || typeof data.files !== "object" || Array.isArray(data.files) || Object.keys(data.files).length > 256) throw new Error("Invalid draft storage")
        for (const [name, entry] of Object.entries(data.files)) {
            this.path(name)
            if (!entry || ![entry.base, entry.text].every(text => text === null || typeof text === "string") || typeof entry.owner !== "boolean" || !Array.isArray(entry.projects) || !entry.projects.every(project => typeof project === "string")) throw new Error("Invalid draft entry")
        }
        return data
    }
    path(name: string): string {
        const file = resolve(this.root, name)
        if (!name.startsWith("content/") || !name.endsWith(".xml") || name.includes("\\") || name.split("/").some(part => !part || part === "." || part === "..") || !inside(join(this.root, "content"), file)) throw new Error("Unsafe draft source")
        let parent = file
        while (!existsSync(parent)) parent = resolve(parent, "..")
        if (!inside(realpathSync(join(this.root, "content")), realpathSync(parent))) throw new Error("Draft source escapes content")
        return file
    }
    overlay(data: Draft_Set): Map<string, string | null> { return new Map(Object.entries(data.files).map(([name, entry]) => [this.path(name), entry.text])) }
    source(file: string, data: Draft_Set): string | null {
        const name = relative(this.root, file).replaceAll("\\", "/")
        return data.files[name] ? data.files[name].text : existsSync(file) ? readFileSync(file, "utf8") : null
    }
    summary(data: Draft_Set, user?: string): Editor_Draft_Status {
        const rebuild = user !== undefined && this.needs_rebuild(user)
        return { pending: Object.keys(data.files).length + (rebuild ? 1 : 0), revision: data.revision, projects: [...new Set(Object.values(data.files).flatMap(entry => entry.projects))], owner: rebuild || Object.values(data.files).some(entry => entry.owner) }
    }
    /** Uploaded files and packages change content at once; this asks the next Publish to rebuild even without XML drafts. */
    needs_rebuild(user: string): boolean { return existsSync(this.file(user) + ".rebuild") }
    mark_rebuild(user: string): void { mkdirSync(this.directory, { recursive: true, mode: 0o700 }); writeFileSync(this.file(user) + ".rebuild", "", { mode: 0o600 }) }
    built(user: string): void { rmSync(this.file(user) + ".rebuild", { force: true }) }
    save(user: string, file: string, text: string | null, project?: string, owner = false): Editor_Draft_Status {
        const data = this.read(user), name = relative(this.root, file).replaceAll("\\", "/")
        this.path(name)
        const previous = data.files[name], base = previous ? previous.base : existsSync(file) ? readFileSync(file, "utf8") : null
        if (base === text) delete data.files[name]
        else data.files[name] = { base, text, projects: [...new Set([...(previous?.projects ?? []), ...(project ? [project] : [])])], owner: previous?.owner === true || !project || owner }
        data.revision = randomUUID(); this.write(user, data)
        return this.summary(data, user)
    }
    write(user: string, data: Draft_Set): void {
        const source = JSON.stringify(data)
        if (Buffer.byteLength(source) > 16 * 1024 * 1024 || Object.keys(data.files).length > 256) throw new Error("Draft storage limit exceeded")
        mkdirSync(this.directory, { recursive: true, mode: 0o700 })
        if (!inside(this.root, realpathSync(this.directory))) throw new Error("Unsafe draft storage")
        const file = this.file(user), temporary = `${file}.${randomUUID()}.tmp`
        try { writeFileSync(temporary, source, { mode: 0o600 }); renameSync(temporary, file) }
        finally { rmSync(temporary, { force: true }) }
    }
    clear(user: string, revision: string): Editor_Draft_Status {
        const data = this.read(user)
        if (data.revision !== revision) throw new Error("Drafts changed; refresh before retrying")
        this.write(user, { version: 1, branch: this.branch, revision: randomUUID(), files: {} })
        return this.summary(this.read(user), user)
    }
}
