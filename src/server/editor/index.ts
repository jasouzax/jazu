/** Owner content transactions. No Git remotes, deployment commands or branch changes. */
import { readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync, renameSync, rmSync } from "node:fs"
import { resolve, join, relative, dirname } from "node:path"
import { execFileSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { parse_xml, type xml_node } from "../../../shared/content/xml.ts"
import { validate_roots } from "../../../shared/content/schema.ts"
import { new_diagnostics, fail_on_errors } from "../../../shared/diag.ts"
import { load_config } from "../../../shared/config.ts"
import { inside, output_directory } from "../../../shared/paths.ts"
import { snapshot_output } from "./output.ts"
import { editor_build, type Editor_Build_Result } from "./build.ts"
import { Project_Codebases } from "./projects.ts"
import { valid_subdomain_id } from "../../../shared/content/ids.ts"

import type { Content_Block, Editor_Command } from "../../../shared/content/editor.ts"
export type { Content_Block, Editor_Command } from "../../../shared/content/editor.ts"
const revision = (source: string) => createHash("sha256").update(source).digest("hex")
const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\ufdd0/g, "&#91;")
export function serialize_content(node: Content_Block): string {
    const attrs = Object.entries(node.attrs).map(([key, value]) => ` ${key}="${escape(value)}"`).join("")
    const parts = node.parts ?? [node.text, ...node.children.map((_, index) => index)]
    const body = parts.map(part => typeof part === "string" ? escape(part) : node.children[part] ? serialize_content(node.children[part]) : "").join("")
    return body ? `<${node.tag}${attrs}>${body}</${node.tag}>` : `<${node.tag}${attrs}/>`
}
function portable(node: xml_node): Content_Block { return { tag: node.tag, attrs: node.attrs, text: node.text, parts: node.parts, children: node.children.map(portable) } }
function check_block(value: Content_Block, depth = 0): void {
    if (depth > 24 || !value || typeof value !== "object" || !/^[a-z][a-z0-9_-]*$/.test(value.tag) || typeof value.text !== "string" || !value.attrs || Array.isArray(value.attrs) || !Array.isArray(value.children) || value.children.length > 512) throw new Error("Invalid content block")
    for (const [name, text] of Object.entries(value.attrs)) if (!/^[a-z][a-z0-9_-]*$/.test(name) || typeof text !== "string") throw new Error("Invalid block attribute")
    if (value.parts && (!Array.isArray(value.parts) || value.parts.some(part => typeof part !== "string" && (!Number.isInteger(part) || part < 0 || part >= value.children.length)))) throw new Error("Invalid block text")
    for (const child of value.children) check_block(child, depth + 1)
}

export class Editor {
    root: string
    branch: string
    out: string
    codebases: Project_Codebases
    projects_enabled: boolean
    ready: Promise<unknown>
    queue: Promise<unknown> = Promise.resolve()
    jobs = new Map<string, { job: string, state: string, result?: unknown, error?: string }>()
    build: (file: string) => Promise<void | Editor_Build_Result>
    constructor(root: string, build?: (file: string) => Promise<void | Editor_Build_Result>, out = "dist", projects: { directory?: string, local_host?: boolean, enabled?: boolean } = {}) {
        this.root = realpathSync(root)
        this.codebases = new Project_Codebases(projects.directory || join(this.root, ".server", "cms", "projects"), projects.local_host)
        this.projects_enabled = projects.enabled !== false
        this.out = output_directory(this.root, out)
        if (["dist-editor", "dist-editor-previous"].some(name => output_directory(this.root, name) === this.out)) throw new Error("Editor output conflicts with its staging directory")
        this.branch = this.git(["branch", "--show-current"]).trim()
        if (!this.branch) throw new Error("Editor requires a named Git branch")
        // Load the rendering vocabulary before HTTP readiness, rather than making the first owner read pay for TSX loading.
        this.ready = Promise.all([import("../../../engine/load/model.ts"), import("../../../engine/routes/model.ts")])
        void this.ready.catch(() => {})
        this.build = build ?? (async file => {
            const stage = output_directory(this.root, "dist-editor")
            snapshot_output(this.root, this.out, stage)
            return editor_build(this.root, stage, file, this.out)
        })
    }
    git(args: string[]): string { return execFileSync("git", ["-C", this.root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: 30000 }).trimEnd() }
    submit(input: Editor_Command): unknown {
        for (const [id, job] of this.jobs) if (this.jobs.size >= 64 && ["done", "failed"].includes(job.state)) {this.jobs.delete(id);this.resource_jobs.delete(id)}
        if (this.jobs.size >= 64) throw new Error("Editor queue is full")
        const job = { job: randomUUID(), state: "queued" } as { job: string, state: string, result?: unknown, error?: string }
        this.jobs.set(job.job, job)
        if(input.resource)this.resource_jobs.set(job.job,`${input.resource.project}:${input.resource.subject}`)
        void this.command(input).then(result => { job.state = "done"; job.result = result }, error => { job.state = "failed"; job.error = error instanceof Error ? error.message : "Content operation failed" })
        return { job: job.job, state: job.state }
    }
    private readonly resource_jobs=new Map<string,string>()
    status(operation: string | undefined,resource?:string): unknown {
        const job = operation ? this.jobs.get(operation) : undefined
        if(operation&&this.resource_jobs.get(operation)!==resource)throw new Error("Editor operation is unavailable")
        if (!job) throw new Error("Editor operation is unavailable; reload the page before retrying")
        return job
    }
    command(input: Editor_Command): Promise<unknown> {
        const task = this.queue.catch(() => {}).then(async () => { await new Promise<void>(done => setImmediate(done)); return this.run(input) })
        this.queue = task; return task
    }
    async run(input: Editor_Command): Promise<unknown> {
        await this.ready
        if (input?.target === "project") return this.project(input)
        if (input?.target === "research") return this.research(input)
        if (!input || !["read", "edit", "create", "delete"].includes(input.action) || typeof input.path !== "string" || !/^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$/.test(input.path) || !/^[a-zA-Z0-9-]{2,20}$/.test(input.lang)) throw new Error("Invalid page command")
        if (this.git(["branch", "--show-current"]).trim() !== this.branch) throw new Error("Editor branch changed; restart the editor")
        const config = await load_config(this.root)
        const { load_site, source_files } = await import("../../../engine/load/model.ts")
        const { synthesize } = await import("../../../engine/routes/model.ts")
        if (!config.languages[input.lang]) throw new Error("Unknown page language")
        const diag = new_diagnostics(), model = load_site(this.root, config, diag, new Date(), "production")
        synthesize(model)
        fail_on_errors(diag)
        if (!inside(this.root, realpathSync(model.content_dir))) throw new Error("Editor content must belong to this Git checkout")
        const sources = source_files(model.content_dir)
        let target: { file: string, source: string, roots: xml_node[], page: xml_node } | undefined
        for (const file of sources) {
            const source = readFileSync(file, "utf8"), roots = parse_xml(source, file)
            const page = roots.find(node => node.tag === "page" && (node.attrs.path || "/") === input.path && (node.attrs.lang || config.default_language) === input.lang)
            if (page) { target = { file, source, roots, page }; break }
        }
        const existing = model.pages.some(page => page.path === input.path && page.lang === input.lang)
        if (input.action === "read") return target ? { editable: true, revision: revision(target.source), name: target.page.attrs.name || "", info: target.page.attrs.info || "", blocks: target.page.children.filter(node => ["hero", "expertise"].includes(node.tag)).map(portable) } : { editable: false, reason: existing ? "This page is generated; edit its source resource." : "Page not found" }
        if (this.git(["status", "--porcelain", "--", relative(this.root, model.content_dir), "config.json"])) throw new Error("Commit or restore local content/config changes before website editing")
        if (input.action === "create" && existing) throw new Error("Page already exists")
        if (input.action === "create" && /^\/projects\//.test(input.path)) throw new Error("Use project creation to create a project and its codebase")
        if (input.action !== "create" && !target) throw new Error("Generated or missing pages cannot be edited here")
        if (target && input.revision !== revision(target.source)) throw new Error("This page changed; reload it before saving")
        if (input.action === "delete" && (input.path === "/" || model.pages.some(page => page.path.startsWith(input.path + "/")))) throw new Error("Delete or move child pages first; the root page cannot be deleted")
        if (input.action === "create" && (/^\/(?:api|assets|people)(?:\/|$)/.test(input.path) || input.path === "/404")) throw new Error("Reserved page path")
        if (input.action === "create" && input.path !== "/") {
            const parent = input.path.slice(0, input.path.lastIndexOf("/")) || "/"
            if (!model.pages.some(page => page.path === parent && page.lang === input.lang)) throw new Error("Create the parent page first")
        }
        const file = target?.file || join(model.content_dir, `editor-${input.lang}-${revision(input.path).slice(0, 20)}.xml`)
        if (!target && existsSync(file) && readFileSync(file, "utf8").trim()) throw new Error("The new page's content file already contains another resource")
        if (!inside(realpathSync(model.content_dir), existsSync(file) ? realpathSync(file) : realpathSync(dirname(file)))) throw new Error("Content path escapes the content directory")
        const roots = target?.roots || [], page = target?.page || parse_xml(`<page path="${escape(input.path)}" lang="${escape(input.lang)}" name="New page"/>`, file)[0]
        if (input.action === "edit" && input.name === page.attrs.name && input.info === (page.attrs.info || "") && Array.isArray(input.blocks)) {
            for (const block of input.blocks) check_block(block)
            if (input.blocks.map(serialize_content).join("\n") === page.children.filter(node => ["hero", "expertise"].includes(node.tag)).map(node => serialize_content(portable(node))).join("\n")) return { unchanged: true }
        }
        if (input.action === "create") roots.push(page)
        if (input.action === "delete") roots.splice(roots.indexOf(page), 1)
        else {
            if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 512 || typeof input.info !== "string") throw new Error("Page name and description are required")
            page.attrs.name = input.name; page.attrs.info = input.info
            const blocks = input.blocks || []
            for (const block of blocks) { check_block(block); if (!["hero", "expertise"].includes(block.tag)) throw new Error("Only hero and expertise blocks can be edited") }
            const parsed = parse_xml(blocks.map(serialize_content).join("\n"), file)
            let index = 0
            page.children = page.children.flatMap(child => ["hero", "expertise"].includes(child.tag) ? parsed[index++] || [] : child)
            page.children.push(...parsed.slice(index)); page.parts = undefined
        }
        const validation = new_diagnostics(); validate_roots(roots, validation); fail_on_errors(validation)
        const updated = roots.map(node => serialize_content(portable(node))).join("\n\n") + "\n"
        if (target?.source === updated) return { unchanged: true }
        const build = await this.publish(file, updated, target?.source, `content(${input.path}): edited through website`, model.content_dir)
        return { commit: this.git(["rev-parse", "HEAD"]), path: input.path, lang: input.lang, ...(build ? { build } : {}) }
    }

    /** Projects create authored resources and independent codebases; Git mutations never run in this.root. */
    async project(input: Editor_Command): Promise<unknown> {
        if (!this.projects_enabled) throw new Error("Project codebases require the repo and editor roles on the same node")
        if (!valid_subdomain_id(input.project || "") || !["read", "create", "edit", "files"].includes(input.action) || input.actor || input.resource) throw new Error("Invalid owner project command")
        const id = input.project!
        if (input.action === "read") return this.codebases.read(id)
        if (input.action === "files") return this.codebases.files(id, input.request!)
        if (input.action === "edit") return this.codebases.change(id, input.git!, input.revision)
        if (this.git(["branch", "--show-current"]) !== this.branch) throw new Error("Editor branch changed; restart the editor")
        const config = await load_config(this.root)
        if (!config.languages[input.lang]) throw new Error("Unknown project language")
        if (input.path !== `/projects/${id}` || typeof input.name !== "string" || !input.name.trim() || input.name.length > 512 || typeof input.info !== "string" || input.info.length > 65536 || input.blocks?.length) throw new Error("Project name, ID and description are required; page sections are not supported")
        const { load_site } = await import("../../../engine/load/model.ts"), { synthesize } = await import("../../../engine/routes/model.ts")
        const diag = new_diagnostics(), model = load_site(this.root, config, diag, new Date(), "production")
        synthesize(model); fail_on_errors(diag)
        if (!inside(this.root, realpathSync(model.content_dir))) throw new Error("Editor content must belong to this Git checkout")
        if (model.pages.some(page => page.path === input.path)) throw new Error("Project already exists")
        if (this.git(["status", "--porcelain", "--", relative(this.root, model.content_dir), "config.json"])) throw new Error("Commit or restore local content/config changes before website editing")
        const file = join(model.content_dir, `cms-project-${id}.xml`)
        if (existsSync(file)) throw new Error("Project content file already exists")
        const source = serialize_content({ tag: "project", attrs: { id, name: input.name.trim(), description: input.info, date: new Date().toISOString().slice(0, 10), lang: input.lang }, text: "", children: [{ tag: "research", attrs: {}, text: "", children: [] }] }) + "\n"
        const validation = new_diagnostics(); validate_roots(parse_xml(source, file), validation); fail_on_errors(validation)
        const author = { name: this.git(["var", "GIT_AUTHOR_IDENT"]).replace(/ <.*$/, ""), email: this.git(["var", "GIT_AUTHOR_IDENT"]).match(/<([^>]+)>/)?.[1] || "" }
        const website_head = this.git(["rev-parse", "HEAD"])
        return this.codebases.create(id, input.name.trim(), input.info, author, async () => {
            const build = await this.publish(file, source, undefined, `content(${input.path}): project created through website`, model.content_dir)
            return { commit: this.git(["rev-parse", "HEAD"]), path: input.path, lang: input.lang, ...(build ? { build } : {}) }
        }, () => existsSync(file) && this.git(["rev-parse", "HEAD"]) !== website_head)
    }

    /** Build, then commit exactly one content file; restore it and the index if anything fails. */
    async publish(file: string, updated: string, source: string | undefined, message: string, content_dir: string): Promise<{ mode: "file" | "full", source: string, rebuilt: number, fallback?: string } | undefined> {
        const previous_head = this.git(["rev-parse", "HEAD"])
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, updated)
        let staged = false
        let result: void | Editor_Build_Result
        try {
            result = await this.build(file)
            if (this.git(["branch", "--show-current"]).trim() !== this.branch || this.git(["rev-parse", "HEAD"]) !== previous_head) throw new Error("Repository changed during the build; retry")
            if (readFileSync(file, "utf8") !== updated) throw new Error("Content changed during the build; reload before retrying")
            const changed = this.git(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", relative(this.root, content_dir), "config.json"]).split("\0").filter(Boolean)
            if (changed.some(entry => entry.slice(3) !== relative(this.root, file).replaceAll("\\", "/"))) throw new Error("Other content changed during the build; reload before retrying")
            this.git(["add", "--", file])
            staged = true
            this.git(["commit", "--only", "-m", message, "--", file])
        } catch (error) {
            const stable = this.git(["branch", "--show-current"]).trim() === this.branch && this.git(["rev-parse", "HEAD"]) === previous_head
            if (stable && existsSync(file) && readFileSync(file, "utf8") === updated) {
                if (source !== undefined) writeFileSync(file, source); else rmSync(file)
            }
            // Only unstage our path. Never touch the user's other staged changes.
            if (stable && staged) this.git(["reset", "--quiet", "HEAD", "--", file])
            throw error
        }
        const stage = output_directory(this.root, "dist-editor"), out = output_directory(this.root, this.out), previous = join(this.root, "dist-editor-previous")
        if (existsSync(stage)) {
            if (existsSync(previous)) { if (!inside(this.root, realpathSync(previous))) throw new Error("Unsafe previous output directory"); rmSync(previous, { recursive: true }) }
            if (existsSync(out)) renameSync(out, previous)
            try { renameSync(stage, out) } catch (error) { if (existsSync(previous)) renameSync(previous, out); throw error }
            const { promote_build_state } = await import("../../../engine/build/target.ts")
            promote_build_state(this.root, stage, out)
        }
        return result ? { mode: result.targeted ? "file" : "full", source: relative(this.root, file).replaceAll("\\", "/"), rebuilt: result.pages - result.skipped, ...(result.fallback ? { fallback: result.fallback } : {}) } : undefined
    }
    /** Read or replace the <research> blocks of one project. Owners always may; collaborators only where the project lists their email. */
    async research(input: Editor_Command): Promise<unknown> {
        if (typeof input.project !== "string" || !/^[a-z0-9-]{1,63}$/.test(input.project) || !/^[a-zA-Z0-9-]{2,20}$/.test(input.lang)) throw new Error("Invalid research command")
        if (input.actor !== undefined && (typeof input.actor !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.actor))) throw new Error("Invalid editor identity")
        if (this.git(["branch", "--show-current"]).trim() !== this.branch) throw new Error("Editor branch changed; restart the editor")
        const config = await load_config(this.root)
        if (!config.languages[input.lang]) throw new Error("Unknown page language")
        const { load_site, source_files } = await import("../../../engine/load/model.ts")
        const diag = new_diagnostics(), model = load_site(this.root, config, diag, new Date(), "production")
        fail_on_errors(diag)
        if (!inside(this.root, realpathSync(model.content_dir))) throw new Error("Editor content must belong to this Git checkout")
        let target: { file: string, source: string, roots: xml_node[], project: xml_node } | undefined
        for (const file of source_files(model.content_dir)) {
            const source = readFileSync(file, "utf8"), roots = parse_xml(source, file)
            const project = roots.find(node => node.tag === "project" && node.attrs.id === input.project && (node.attrs.lang || config.default_language) === input.lang)
            if (project) { target = { file, source, roots, project }; break }
        }
        const refuse = (reason: string) => { if (input.action === "edit") throw new Error(reason); return { editable: false, reason } }
        if (!target) return refuse("This project is not available for editing")
        const allowed = input.resource ? input.resource.project===input.project&&(input.action==="read"?input.resource.read:input.resource.write) : input.actor === undefined || (target.project.attrs.collaborators ?? "").split(",").some(email => email.trim().toLowerCase() === input.actor!.toLowerCase())
        if (!allowed) return refuse("Only the owner and listed collaborators can edit this project")
        const research = target.project.children.find(node => node.tag === "research")
        if (!research) return refuse("This project has no research section")
        const current = () => research.children.map(node => serialize_content(portable(node)))
        if (input.action === "read") return { editable: input.resource?.write??true, revision: revision(target.source), name: target.project.attrs.name, blocks: research.children.map(portable) }
        if (input.action !== "edit" || !Array.isArray(input.blocks) || input.blocks.length > 512) throw new Error("Invalid research command")
        if (this.git(["status", "--porcelain", "--", relative(this.root, model.content_dir), "config.json"])) throw new Error("Commit or restore local content/config changes before website editing")
        if (input.revision !== revision(target.source)) throw new Error("This project changed; reload it before saving")
        for (const block of input.blocks) { check_block(block); if (!["header", "abstract", "keywords", "point"].includes(block.tag)) throw new Error("Only header, abstract, keywords and point blocks can be edited") }
        const serialized = input.blocks.map(serialize_content)
        if (serialized.join("\n") === current().join("\n")) return { unchanged: true }
        const parsed = parse_xml(`<research>${serialized.join("\n")}</research>`, target.file)[0]
        research.children = parsed.children; research.parts = undefined; research.text = ""
        for (const child of research.children) child.parent = research
        const validation = new_diagnostics(); validate_roots(target.roots, validation); fail_on_errors(validation)
        const updated = target.roots.map(node => serialize_content(portable(node))).join("\n\n") + "\n"
        if (updated === target.source) return { unchanged: true }
        const build = await this.publish(target.file, updated, target.source, `content(/projects/${input.project}): research edited through website`, model.content_dir)
        return { commit: this.git(["rev-parse", "HEAD"]), project: input.project, lang: input.lang, ...(build ? { build } : {}) }
    }
}
