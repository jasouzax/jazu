/** Owner content transactions. No Git remotes, deployment commands or branch changes. */
import { readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync, renameSync, rmSync } from "node:fs"
import { join, dirname } from "node:path"
import { execFileSync, execFile } from "node:child_process"
import { promisify } from "node:util"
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
import { Editor_Drafts, type Draft_Set } from "./drafts.ts"
import { draft_preview } from "./preview.ts"

import type { Content_Block, Editor_Command } from "../../../shared/content/editor.ts"
export type { Content_Block, Editor_Command } from "../../../shared/content/editor.ts"
const revision = (source: string) => createHash("sha256").update(source).digest("hex")
const execute = promisify(execFile)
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
    drafts: Editor_Drafts
    publishing = ""
    queue: Promise<unknown> = Promise.resolve()
    jobs = new Map<string, { job: string, state: string, result?: unknown, error?: string }>()
    build: (file: string, overlay?: ReadonlyMap<string, string | null>) => Promise<void | Editor_Build_Result>
    constructor(root: string, build?: (file: string, overlay?: ReadonlyMap<string, string | null>) => Promise<void | Editor_Build_Result>, out = "dist", projects: { directory?: string, local_host?: boolean, enabled?: boolean } = {}) {
        this.root = realpathSync(root)
        this.codebases = new Project_Codebases(projects.directory || join(this.root, ".server", "cms", "projects"), projects.local_host)
        this.projects_enabled = projects.enabled !== false
        this.out = output_directory(this.root, out)
        if (["dist-editor", "dist-editor-previous"].some(name => output_directory(this.root, name) === this.out)) throw new Error("Editor output conflicts with its staging directory")
        this.branch = this.git(["branch", "--show-current"]).trim()
        if (!this.branch) throw new Error("Editor requires a named Git branch")
        this.drafts = new Editor_Drafts(this.root, this.branch)
        // Load the rendering vocabulary before HTTP readiness, rather than making the first owner read pay for TSX loading.
        this.ready = Promise.all([import("../../../engine/load/model.ts"), import("../../../engine/routes/model.ts")])
        void this.ready.catch(() => {})
        this.build = build ?? (async (file, overlay) => {
            const stage = output_directory(this.root, "dist-editor")
            snapshot_output(this.root, this.out, stage)
            return editor_build(this.root, stage, file, this.out, overlay)
        })
    }
    git(args: string[]): string { return execFileSync("git", ["-C", this.root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: 30000 }).trimEnd() }
    async git_async(args: string[]): Promise<string> { return (await execute("git", ["-C", this.root, ...args], { encoding: "utf8", windowsHide: true, timeout: 30000 })).stdout.trimEnd() }
    user(input: Editor_Command): string { return input.editor_user || input.resource?.subject || input.actor || "local" }
    async model(input: Editor_Command) {
        const config = await load_config(this.root), { load_site } = await import("../../../engine/load/model.ts"), { synthesize } = await import("../../../engine/routes/model.ts")
        const diag = new_diagnostics(), model = load_site(this.root, config, diag, new Date(), "production", false, this.drafts.overlay(this.drafts.read(this.user(input))))
        synthesize(model); fail_on_errors(diag)
        return model
    }
    sources(data: Draft_Set): string[] {
        const { source_files } = this.modules!
        return [...new Set([...source_files(join(this.root, "content")), ...this.drafts.overlay(data).keys()])].filter(file => this.drafts.source(file, data) !== null).sort()
    }
    private modules?: typeof import("../../../engine/load/model.ts")
    save(input: Editor_Command, file: string, text: string | null, project?: string, owner = false): unknown {
        const user = this.user(input)
        if (this.publishing === user) throw new Error("Publication is in progress; wait before saving more drafts")
        this.require_recovered(user)
        const draft = this.drafts.save(user, file, text, project, owner)
        return { draft: true, ...draft, path: input.path, lang: input.lang }
    }
    submit(input: Editor_Command): unknown {
        for (const [id, job] of this.jobs) if (this.jobs.size >= 64 && ["done", "failed"].includes(job.state)) {this.jobs.delete(id);this.resource_jobs.delete(id);this.job_users.delete(id)}
        if (this.jobs.size >= 64) throw new Error("Editor queue is full")
        const job = { job: randomUUID(), state: "queued" } as { job: string, state: string, result?: unknown, error?: string }
        this.jobs.set(job.job, job)
        this.job_users.set(job.job, this.user(input))
        if(input.resource)this.resource_jobs.set(job.job,`${input.resource.project}:${input.resource.subject}`)
        void this.command(input).then(result => { job.state = "done"; job.result = result }, error => { job.state = "failed"; job.error = error instanceof Error ? error.message : "Content operation failed" })
        return { job: job.job, state: job.state }
    }
    private readonly resource_jobs=new Map<string,string>()
    private readonly job_users = new Map<string, string>()
    status(operation: string | undefined,resource?:string,user = "local"): unknown {
        const job = operation ? this.jobs.get(operation) : undefined
        if(operation&&this.resource_jobs.get(operation)!==resource)throw new Error("Editor operation is unavailable")
        if (operation && this.job_users.get(operation) !== user) throw new Error("Editor operation is unavailable")
        if (!job) throw new Error("Editor operation is unavailable; reload the page before retrying")
        return job
    }
    command(input: Editor_Command): Promise<unknown> {
        if (input?.action === "publish") return this.publish_drafts(input)
        const task = this.queue.catch(() => {}).then(async () => { await new Promise<void>(done => setImmediate(done)); return this.run(input) })
        this.queue = task; return task
    }
    async run(input: Editor_Command): Promise<unknown> {
        if (!input || typeof input !== "object") throw new Error("Invalid page command")
        await this.ready
        this.modules ??= await import("../../../engine/load/model.ts")
        const user = this.user(input), draft = this.drafts.read(user)
        if (input?.action === "drafts") return { ...this.drafts.summary(draft), publishing: this.publishing === user }
        if (input?.action === "discard") { if (this.publishing === user) throw new Error("Publication is in progress"); this.require_recovered(user); return { draft: true, ...this.drafts.clear(user, input.revision || "") } }
        if (input?.action === "preview") { this.authorize_drafts(input, draft); return draft_preview(await this.model(input), this.out, input.path, input.lang) }
        if (input?.target === "project") return this.project(input)
        if (input?.target === "research") return this.research(input)
        if (!input || !["read", "edit", "create", "delete"].includes(input.action) || typeof input.path !== "string" || !/^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$/.test(input.path) || !/^[a-zA-Z0-9-]{2,20}$/.test(input.lang)) throw new Error("Invalid page command")
        const config = await load_config(this.root)
        if (!config.languages[input.lang]) throw new Error("Unknown page language")
        const model = await this.model(input)
        if (!inside(this.root, realpathSync(model.content_dir))) throw new Error("Editor content must belong to this Git checkout")
        const sources = this.sources(draft)
        let target: { file: string, source: string, roots: xml_node[], page: xml_node } | undefined
        for (const file of sources) {
            const source = this.drafts.source(file, draft)!, roots = parse_xml(source, file)
            const page = roots.find(node => node.tag === "page" && (node.attrs.path || "/") === input.path && (node.attrs.lang || config.default_language) === input.lang)
            if (page) { target = { file, source, roots, page }; break }
        }
        const existing = model.pages.some(page => page.path === input.path && page.lang === input.lang)
        if (input.action === "read") return target ? { editable: true, revision: revision(target.source), name: target.page.attrs.name || "", info: target.page.attrs.info || "", blocks: target.page.children.filter(node => ["hero", "expertise"].includes(node.tag)).map(portable) } : { editable: false, reason: existing ? "This page is generated; edit its source resource." : "Page not found" }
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
        if (!target && this.drafts.source(file, draft)?.trim()) throw new Error("The new page's content file already contains another resource")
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
        return this.save(input, file, roots.length ? updated : null)
    }

    /** Projects create authored resources and independent codebases; Git mutations never run in this.root. */
    async project(input: Editor_Command): Promise<unknown> {
        if (!this.projects_enabled) throw new Error("Project codebases require the repo and editor roles on the same node")
        if (!valid_subdomain_id(input.project || "") || !["read", "create", "edit", "files"].includes(input.action) || input.actor || input.resource) throw new Error("Invalid owner project command")
        const id = input.project!
        const user = this.user(input)
        if (input.action === "read") return this.codebases.read(id, user)
        if (input.action === "files") return this.codebases.files(id, input.request!, user)
        if (input.action === "edit") return this.codebases.change(id, input.git!, input.revision, user)
        const config = await load_config(this.root)
        if (!config.languages[input.lang]) throw new Error("Unknown project language")
        if (input.path !== `/projects/${id}` || typeof input.name !== "string" || !input.name.trim() || input.name.length > 512 || typeof input.info !== "string" || input.info.length > 65536 || input.blocks?.length) throw new Error("Project name, ID and description are required; page sections are not supported")
        const model = await this.model(input)
        if (!inside(this.root, realpathSync(model.content_dir))) throw new Error("Editor content must belong to this Git checkout")
        if (model.pages.some(page => page.path === input.path)) throw new Error("Project already exists")
        const file = join(model.content_dir, `cms-project-${id}.xml`)
        if (this.drafts.source(file, this.drafts.read(user)) !== null) throw new Error("Project content file already exists")
        const source = serialize_content({ tag: "project", attrs: { id, name: input.name.trim(), description: input.info, date: new Date().toISOString().slice(0, 10), lang: input.lang }, text: "", children: [{ tag: "research", attrs: {}, text: "", children: [] }] }) + "\n"
        const validation = new_diagnostics(); validate_roots(parse_xml(source, file), validation); fail_on_errors(validation)
        const ident = await this.git_async(["var", "GIT_AUTHOR_IDENT"])
        const author = { name: ident.replace(/ <.*$/, ""), email: ident.match(/<([^>]+)>/)?.[1] || "" }
        return this.codebases.create(id, input.name.trim(), input.info, author, async () => this.save(input, file, source, id, true), () => true, user)
    }

    /** Build a frozen private overlay; acquire the short source transaction only after compilation succeeds. */
    require_recovered(user: string): void {
        const journal = join(this.root, ".server", "editor", "publication.json")
        if (existsSync(journal) && JSON.parse(readFileSync(journal, "utf8")).user === user) throw new Error("Retry Publish to finish the previous publication before changing drafts")
    }
    async publish_drafts(input: Editor_Command): Promise<unknown> {
        const user = this.user(input)
        if (this.publishing) throw new Error("Another publication is in progress")
        this.publishing = user
        try {
            await this.ready; await this.queue.catch(() => {})
            const draft = this.drafts.read(user), summary = this.drafts.summary(draft)
            if (draft.revision !== input.revision) throw new Error("Drafts changed; refresh before publishing")
            if (!summary.pending) return { draft: true, ...summary, unchanged: true }
            this.authorize_drafts(input, draft)
            const journal = join(this.root, ".server", "editor", "publication.json")
            if (existsSync(journal)) {
                const recovery = JSON.parse(readFileSync(journal, "utf8"))
                if (recovery.user !== user || recovery.revision !== draft.revision || recovery.head !== await this.git_async(["rev-parse", "HEAD"])) throw new Error("A previous publication needs recovery before publishing another draft")
                this.check_sources(draft, true)
                await this.swap_output()
                for (const id of summary.projects) this.codebases.publish(id, user)
                const result = this.drafts.clear(user, draft.revision); rmSync(journal)
                return { draft: true, ...result, commit: recovery.head, recovered: true }
            }
            const head = await this.git_async(["rev-parse", "HEAD"]), config = readFileSync(join(this.root, "config.json"), "utf8")
            if (await this.git_async(["branch", "--show-current"]) !== this.branch) throw new Error("Editor branch changed; restart the editor")
            if (await this.git_async(["status", "--porcelain", "--", "content", "config.json"])) throw new Error("Commit or restore local content/config changes before publishing")
            this.check_sources(draft)
            await this.model(input)
            const build = await this.build("", this.drafts.overlay(draft))
            const transaction = this.queue.catch(() => {}).then(async () => {
                if (await this.git_async(["rev-parse", "HEAD"]) !== head || await this.git_async(["branch", "--show-current"]) !== this.branch || readFileSync(join(this.root, "config.json"), "utf8") !== config) throw new Error("Website changed during publication; drafts were retained")
                if (await this.git_async(["status", "--porcelain", "--", "content", "config.json"])) throw new Error("Content changed during publication; drafts were retained")
                this.check_sources(draft)
                const paths = Object.keys(draft.files), written: string[] = []
                let staged = false, committed = false
                try {
                    for (const name of paths) { this.write_source(name, draft.files[name].text); written.push(name) }
                    this.check_sources(draft, true)
                    await this.git_async(["add", "--all", "--", ...paths]); staged = true
                    this.check_sources(draft, true)
                    await this.git_async(["commit", "--only", "-m", "feat(content): publish website drafts", "--", ...paths]); committed = true
                    const commit = await this.git_async(["rev-parse", "HEAD"])
                    writeFileSync(journal, JSON.stringify({ user, revision: draft.revision, head: commit }), { mode: 0o600 })
                    this.check_sources(draft, true)
                    await this.swap_output()
                    for (const id of summary.projects) this.codebases.publish(id, user)
                    const result = this.drafts.clear(user, draft.revision); rmSync(journal)
                    return { draft: true, ...result, commit, ...(build ? { build } : {}) }
                } catch (error) {
                    if (!committed && await this.git_async(["rev-parse", "HEAD"]) === head) {
                        for (const name of written) if (this.drafts.source(this.drafts.path(name), { ...draft, files: {} }) === draft.files[name].text) this.write_source(name, draft.files[name].base)
                        if (staged) {
                            const own_index: string[] = []
                            for (const name of paths) {
                                const indexed = await execute("git", ["-C", this.root, "show", `:${name}`], { encoding: "utf8", windowsHide: true, timeout: 30000 }).then(result => result.stdout, () => null)
                                if (indexed === draft.files[name].text) own_index.push(name)
                            }
                            if (own_index.length) await this.git_async(["reset", "--quiet", "HEAD", "--", ...own_index])
                        }
                    }
                    throw error
                }
            })
            this.queue = transaction
            return await transaction
        } finally { this.publishing = "" }
    }
    authorize_drafts(input: Editor_Command, draft: Draft_Set): void {
        const summary = this.drafts.summary(draft)
        if (input.actor && summary.owner) throw new Error("Only the owner may publish page or project drafts")
        for (const id of summary.projects) {
            if (input.draft_grants?.includes(id) || !input.actor) continue
            const found = Object.keys(draft.files).some(name => {
                const file = this.drafts.path(name)
                return existsSync(file) && parse_xml(readFileSync(file, "utf8"), file).some(node => node.tag === "project" && node.attrs.id === id && (node.attrs.collaborators || "").split(",").some(email => email.trim().toLowerCase() === input.actor!.toLowerCase()))
            })
            if (!found) throw new Error("Project publication is no longer authorized")
        }
    }
    check_sources(draft: Draft_Set, updated = false): void {
        for (const [name, entry] of Object.entries(draft.files)) {
            const file = this.drafts.path(name), actual = existsSync(file) ? readFileSync(file, "utf8") : null
            if (actual !== (updated ? entry.text : entry.base)) throw new Error("Content changed: " + name + "; drafts were retained")
        }
    }
    write_source(name: string, text: string | null): void {
        const file = this.drafts.path(name)
        if (text === null) { rmSync(file, { force: true }); return }
        mkdirSync(dirname(file), { recursive: true })
        const temporary = file + "." + randomUUID() + ".tmp"
        try { writeFileSync(temporary, text); renameSync(temporary, file) } finally { rmSync(temporary, { force: true }) }
    }
    async swap_output(): Promise<void> {
        const stage = output_directory(this.root, "dist-editor"), out = output_directory(this.root, this.out), previous = output_directory(this.root, "dist-editor-previous")
        if (!existsSync(stage)) return
        if (existsSync(previous)) { if (!inside(this.root, realpathSync(previous))) throw new Error("Unsafe previous output directory"); rmSync(previous, { recursive: true }) }
        if (existsSync(out)) renameSync(out, previous)
        try { renameSync(stage, out) } catch (error) { if (existsSync(previous)) renameSync(previous, out); throw error }
        const { promote_build_state } = await import("../../../engine/build/target.ts")
        promote_build_state(this.root, stage, out)
    }
    /** Read or replace the <research> blocks of one project. Owners always may; collaborators only where the project lists their email. */
    async research(input: Editor_Command): Promise<unknown> {
        if (typeof input.project !== "string" || !/^[a-z0-9-]{1,63}$/.test(input.project) || !/^[a-zA-Z0-9-]{2,20}$/.test(input.lang)) throw new Error("Invalid research command")
        if (input.actor !== undefined && (typeof input.actor !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.actor))) throw new Error("Invalid editor identity")
        const config = await load_config(this.root)
        if (!config.languages[input.lang]) throw new Error("Unknown page language")
        const model = await this.model(input), draft = this.drafts.read(this.user(input))
        if (!inside(this.root, realpathSync(model.content_dir))) throw new Error("Editor content must belong to this Git checkout")
        let target: { file: string, source: string, roots: xml_node[], project: xml_node } | undefined
        for (const file of this.sources(draft)) {
            const source = this.drafts.source(file, draft)!, roots = parse_xml(source, file)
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
        return this.save(input, target.file, updated, input.project)
    }
}
