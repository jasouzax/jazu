/** Browser execution sessions are scoped to a source and computer, never to a mounted View. */
import type { desk_window } from "../../index.ts"
import { document_of, latest_bytes, subscribe_edits, subscribe_saves, resource_identity, is_dirty } from "../../plugin/flow.ts"
import { entry_key, valid_path } from "../collection/model.ts"
import { collection_entries } from "../collection.ts"
import { compute_of } from "../../host/agent.ts"
import { selected_compute, compute_filesystem, computes_initialized } from "../../menu/computes.ts"
import { filesystem_initialized } from "../../fs/opfs.ts"
import { make_fs } from "../../fs/vfs.ts"
import { local_file_path } from "../../fs/paths.ts"
import { start_process, kill, kernel, make_stream, type proc } from "../../kernel/process.ts"
import { Log_Store } from "../../server/script_model.ts"
import type { Program_Run, Program_Phase } from "../../../shared/protocol/wire.ts"
import type { Program_Session, Program_Display } from "./view.ts"
import type { fs_api } from "../../kernel/types.ts"
import { language_of, entrypoint } from "./project.ts"

const sources = new WeakMap<desk_window, Local_Program>(), paths = new Map<string, Local_Program>()
const attachments = new WeakMap<desk_window, object>()
const policies = new WeakMap<desk_window, string>()
const locations = new WeakMap<Local_Program, string>()
export function local_program(item: desk_window): Local_Program {
    const owner = document_of(item.parent && item.development ? item.parent : item), computer = compute_of(owner, selected_compute)
    const attached = sources.get(item)
    if (attached && attached.owner !== owner && !item.parent && !item.picks.own && attachments.get(item) === resource_identity(item)) return attached
    const key = owner.path ? `${computer}\0${owner.path}` : ""
    const previous = sources.get(owner)
    let session = previous?.accepts(owner, computer) ? previous : key ? paths.get(key) : undefined
    const old_key = session ? locations.get(session) : undefined
    if (!session) { session = new Local_Program(owner, computer); sources.set(owner, session); if (key) paths.set(key, session) }
    session.update(owner)
    if (item.el.dataset.programAutorun !== undefined && policies.get(item) !== item.el.dataset.programAutorun) { policies.set(item, item.el.dataset.programAutorun); session.set_auto(item.el.dataset.programAutorun === "save") }
    if (item.el.dataset.programOutput !== undefined) session.initial_output = item.el.dataset.programOutput
    if (old_key && old_key !== key && paths.get(old_key) === session) paths.delete(old_key)
    if (key) paths.set(key, session)
    locations.set(session, key)
    sources.set(owner, session); sources.set(item, session); attachments.set(item, resource_identity(item))
    return session
}

export class Local_Program implements Program_Session {
    readonly auto_on_save = true
    readonly key = crypto.randomUUID()
    readonly store = new Log_Store()
    readonly listeners = new Set<() => void>()
    language: string
    auto: boolean
    initial_output?: string
    readonly computer: string
    owner: desk_window
    private revision = 0
    private next_log = 0
    private source_read = 0
    private controller?: AbortController
    private process?: proc
    private timer?: ReturnType<typeof setTimeout>
    private readonly owners = new WeakMap<desk_window, { identity: object, off(): void, fingerprint: unknown[] }>()
    private source_path: string
    private source_file: Blob | null
    private readonly project: boolean
    private files: { name: string, file: Blob, mime: string }[] = []
    private frame?: { displays(): Program_Display[], stop(): void, evaluate(code: string): void }
    constructor(owner: desk_window, computer: string) {
        this.owner = owner; this.computer = computer
        this.source_path = owner.path; this.source_file = owner.file; this.project = !!owner.folder_view
        this.language = owner.folder_view ? "project" : language_of(owner.name, owner.mime) || "python"
        this.auto = owner.el.closest<HTMLElement>(".desk")?.dataset.workflow === "development"
        document.addEventListener("jazu:fs", event => {
            const path = (event as CustomEvent<{ path?: string }>).detail?.path
            // Directory refreshes and sibling /tmp files are not edits to this single source.
            if (!this.project && this.auto && selected_compute() === computer && path && path === local_file_path(this.source_path)) void this.saved_source(path)
        })
    }
    subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener) }
    notify(): void { for (const listener of this.listeners) listener() }
    private changed(): void {
        clearTimeout(this.timer)
        const files = this.files.map(file => ({ ...file }))
        if (this.auto) this.timer = setTimeout(() => this.start(files), 600)
    }
    accepts(owner: desk_window, computer: string): boolean { return computer === this.computer && this.owners.get(owner)?.identity === resource_identity(owner) }
    update(owner: desk_window): void {
        const identity = resource_identity(owner), previous = this.owners.get(owner)
        if (owner.path !== this.source_path && previous?.identity !== identity) return
        this.owner = owner
        this.source_path = owner.path
        const next = [owner.file, latest_bytes(owner), owner.collection_revision, owner.path]
        if (!previous || previous.identity !== identity || previous.fingerprint[0] !== owner.file) this.source_file = owner.file
        if (!previous || previous.identity !== identity) {
            previous?.off()
            const edits = subscribe_edits(owner, () => {
                if (resource_identity(owner) !== identity) return
                if (!is_dirty(owner)) this.source_file = owner.file
                this.owner = owner; this.source_path = owner.path; this.capture(owner)
            })
            const saved = subscribe_saves(owner, () => {
                if (resource_identity(owner) !== identity) return
                this.source_file = owner.file; this.capture(owner); if (!is_dirty(owner)) this.changed()
            })
            this.owners.set(owner, { identity, off: () => { edits(); saved() }, fingerprint: next })
        } else previous.fingerprint = next
        this.capture(owner)
    }
    private capture(owner: desk_window): void {
        const entries = this.project ? collection_entries(owner).filter(entry => entry.mime !== "inode/directory") : [{ name: owner.name || "main.py", file: this.source_file || owner.file!, mime: owner.mime }]
        const bytes = !this.project && is_dirty(owner) ? latest_bytes(owner) : undefined
        this.files = entries.map(entry => ({ name: entry.name, mime: entry.mime, file: bytes ? new Blob([new Uint8Array(bytes)], { type: entry.mime }) : entry.file }))
    }
    /** Persist a Codebase entry on its pinned computer; the normal Save action accepts the draft afterwards. */
    async save_file(key: string, file: Blob): Promise<void> {
        const owner = this.owner, identity = resource_identity(owner)
        const entry = owner.uploads?.find(entry => entry_key(entry) === key)
        if (!entry || !valid_path(entry.name)) throw new Error("Codebase file is unavailable")
        const name = entry.name
        await filesystem_initialized(); await computes_initialized()
        const root = compute_filesystem(this.computer)
        if (!root) throw new Error("Program computer is unavailable")
        const fs = make_fs(() => [], 1000, root), directory = `/home/user/Codebase-${this.key}`
        let parent = directory
        if (!await fs.stat(parent)) await fs.mkdir(parent)
        for (const part of name.split("/").slice(0, -1)) { parent += `/${part}`; if (!await fs.stat(parent)) await fs.mkdir(parent) }
        await fs.write_bytes!(`${directory}/${name}`, new Uint8Array(await file.arrayBuffer()))
        if (resource_identity(owner) !== identity || !owner.uploads?.some(entry => entry_key(entry) === key && entry.name === name)) throw new Error("Codebase changed while saving")
        owner.uploads = owner.uploads.map(entry => entry_key(entry) === key ? { ...entry, file } : entry)
        owner.collection_revision = (owner.collection_revision || 0) + 1
    }
    private async saved_source(path: string): Promise<void> {
        const revision = ++this.source_read
        try {
            const root = compute_filesystem(this.computer)
            if (!root) throw new Error("Program computer is unavailable")
            const fs = make_fs(() => [], 1000, root), bytes = await fs.read_bytes!(path)
            if (revision !== this.source_read || !this.auto || local_file_path(this.source_path) !== path) return
            this.source_file = new Blob([new Uint8Array(bytes)], { type: this.files[0]?.mime })
            if (this.accepts(this.owner, this.computer) && is_dirty(this.owner)) { this.capture(this.owner); return }
            if (this.files[0]) this.files[0] = { ...this.files[0], file: this.source_file }
            this.changed()
        } catch (error) {
            const run = this.store.runs(this.key).at(-1)
            if (run && this.auto && revision === this.source_read) this.log(run, String(error) + "\n", true)
        }
    }
    set_auto(value: boolean): void { this.auto = value; if (!value) { ++this.source_read; clearTimeout(this.timer) } this.notify() }
    displays(): Program_Display[] { return this.frame?.displays() ?? [] }
    get evaluate(): ((code: string) => void) | undefined { return this.language === "html" ? code => this.frame?.evaluate(code) : undefined }
    get can_evaluate(): boolean { return this.language === "html" && !!this.frame && this.store.runs(this.key).at(-1)?.phase === "running" }
    input(data: string): void { if (this.process?.running) this.process.stdin.write(data) }
    clear(): void {
        const run = this.store.runs(this.key).at(-1)
        this.store.clear(this.key)
        if (run) this.store.update_run(this.key, run)
        this.notify()
    }
    private log(run: Program_Run, message: string, error = false): void {
        this.store.add(this.key, { id: ++this.next_log, time: Date.now(), run_id: run.id, level: error ? "error" : "log", text: message }); this.notify()
    }
    private phase(run: Program_Run, phase: Program_Phase): void { run.phase = phase; this.store.update_run(this.key, run); this.notify() }
    stop(replacing = false): void {
        ++this.source_read
        ++this.revision; clearTimeout(this.timer); this.controller?.abort(); this.frame?.stop(); this.frame = undefined
        if (this.process) kill(this.process.pid)
        const run = this.store.runs(this.key).at(-1)
        if (run && ["setup", "compile", "running"].includes(run.phase)) { run.phase = "stopped"; this.store.update_run(this.key, run); if (!replacing) this.notify() }
    }
    start(files = this.files): void {
        this.stop(true)
        const revision = this.revision, controller = this.controller = new AbortController(), signal = controller.signal
        const run: Program_Run = { id: crypto.randomUUID(), time: Date.now(), phase: "setup" }
        this.store.update_run(this.key, run); this.notify()
        void this.execute(run, signal, files.map(file => ({ ...file }))).catch(error => { if (revision === this.revision && !signal.aborted) { this.log(run, String(error), true); this.phase(run, "error") } })
    }
    private async command(argv: string[], fs: fs_api, cwd: string, run: Program_Run, signal: AbortSignal, compiling: boolean): Promise<number> {
        signal.throwIfAborted()
        if (compiling) this.phase(run, "compile")
        const stdin = make_stream()
        const process = this.process = start_process(argv, { filesystem: fs, stdin, root: true, interactive: true, cwd, env: { PATH: "/bin", HOME: "/home/user", PYTHONUNBUFFERED: "1", JAZU_COMPUTE: this.computer } })
        const ready = () => { if (!signal.aborted && !compiling) this.phase(run, "running") }
        process.start_listeners.add(ready); if (process.started) ready()
        const write = (message: string, error: boolean) => { if (!signal.aborted) this.log(run, message, error) }
        for (const entry of process.screen) write(entry.text, entry.err)
        process.listeners.add(write)
        const abort = () => kill(process.pid); signal.addEventListener("abort", abort, { once: true })
        try { return await process.done }
        finally { signal.removeEventListener("abort", abort); process.listeners.delete(write); process.start_listeners.delete(ready); kernel.table.delete(process.pid); if (this.process === process) this.process = undefined }
    }
    private async execute(run: Program_Run, signal: AbortSignal, entries: { name: string, file: Blob, mime: string }[]): Promise<void> {
        await filesystem_initialized(); await computes_initialized(); signal.throwIfAborted()
        const root = compute_filesystem(this.computer)
        if (!root) throw new Error("Program computer is unavailable")
        const fs = make_fs(() => [], 1000, root), directory = `/tmp/program-${run.id}`
        await fs.mkdir(directory)
        try {
            if (!entries.length || entries.some(entry => !entry.file)) throw new Error("Add source files to the Codebase")
            const entry = this.project ? entrypoint(entries.map(entry => entry.name)) : entries[0].name
            this.language = language_of(entry, entries.find(file => file.name === entry)?.mime) || "unsupported"; this.notify()
            for (const file of entries) {
                signal.throwIfAborted()
                const parts = file.name.split("/")
                if (parts.some(part => !part || part === "." || part === ".." || /[\\\0]/.test(part))) throw new Error("Invalid codebase path")
                let parent = directory
                for (const part of parts.slice(0, -1)) { parent += `/${part}`; if (!await fs.stat(parent)) await fs.mkdir(parent) }
                await fs.write_bytes!(`${directory}/${file.name}`, new Uint8Array(await file.file.arrayBuffer()))
            }
            signal.throwIfAborted()
            const source = `${directory}/${entry}`
            if (this.language === "html") {
                const { html_program } = await import("./html.ts")
                signal.throwIfAborted()
                const frame = await html_program(entries, entry, signal, (message, error) => { if (!signal.aborted) this.log(run, message + "\n", error) }, failed => { if (!signal.aborted) this.phase(run, failed ? "error" : "running") })
                if (signal.aborted) { frame.stop(); return }
                this.frame = frame
                this.notify(); return
            }
            let code: number
            if (this.language === "c") {
                code = await this.command(["clang", source, "-o", `${directory}/main.wasm`], fs, directory, run, signal, true)
                if (!code) code = await this.command(["wasm-runner", `${directory}/main.wasm`], fs, directory, run, signal, false)
            } else if (this.language === "python") code = await this.command(["python3", source], fs, directory, run, signal, false)
            else throw new Error(`Unsupported program language: ${entry}`)
            if (!signal.aborted) this.phase(run, code ? "error" : "success")
        } finally {
            await fs.remove(directory, true)
        }
    }
}
