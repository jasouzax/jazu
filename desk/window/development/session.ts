/** Browser execution sessions are scoped to a source and computer, never to a mounted View. */
import type { desk_window } from "../../index.ts"
import { document_of, latest_bytes, subscribe_edits } from "../../plugin/flow.ts"
import { collection_entries } from "../collection.ts"
import { compute_of } from "../../host/agent.ts"
import { selected_compute, compute_filesystem, computes_initialized } from "../../menu/computes.ts"
import { filesystem_initialized } from "../../fs/opfs.ts"
import { make_fs } from "../../fs/vfs.ts"
import { start_process, kill, kernel, make_stream, type proc } from "../../kernel/process.ts"
import { Log_Store } from "../../server/script_model.ts"
import type { Program_Run, Program_Phase } from "../../../shared/protocol/wire.ts"
import type { Program_Session, Program_Display } from "./view.ts"
import type { fs_api } from "../../kernel/types.ts"
import { language_of, entrypoint } from "./project.ts"

const sources = new WeakMap<desk_window, Local_Program>(), paths = new Map<string, Local_Program>()
export function local_program(item: desk_window): Local_Program {
    const owner = document_of(item.parent && item.development ? item.parent : item), computer = compute_of(owner, selected_compute)
    const attached = sources.get(item)
    if (attached && attached.owner !== owner && !item.parent && !item.picks.own) return attached
    const key = owner.path ? `${computer}\0${owner.path}` : ""
    let session = key ? paths.get(key) : sources.get(owner)
    if (!session) { session = new Local_Program(owner, computer); sources.set(owner, session); if (key) paths.set(key, session) }
    sources.set(item, session); session.update(owner); return session
}

export class Local_Program implements Program_Session {
    readonly key = crypto.randomUUID()
    readonly store = new Log_Store()
    readonly listeners = new Set<() => void>()
    language: string
    auto: boolean
    readonly computer: string
    owner: desk_window
    private revision = 0
    private next_log = 0
    private controller?: AbortController
    private process?: proc
    private timer?: ReturnType<typeof setTimeout>
    private fingerprint: unknown[] = []
    private readonly source_path: string
    private readonly project: boolean
    private files: { name: string, file: Blob, mime: string }[] = []
    private frame?: { displays(): Program_Display[], stop(): void, evaluate(code: string): void }
    constructor(owner: desk_window, computer: string) {
        this.owner = owner; this.computer = computer
        this.source_path = owner.path; this.project = !!owner.folder_view
        this.language = owner.folder_view ? "project" : language_of(owner.name, owner.mime) || "python"
        this.auto = owner.el.closest<HTMLElement>(".desk")?.dataset.workflow === "development"
        subscribe_edits(owner, () => { if (owner.path === this.source_path) { this.capture(); this.changed() } })
        document.addEventListener("jazu:fs", event => {
            const path = (event as CustomEvent<{ path?: string }>).detail?.path
            // Execution snapshots are output, never source changes (single-file starters also live in /tmp).
            if (path?.startsWith("/tmp/program-")) return
            const directory = this.source_path.replace(/^file:\/\//, "").replace(/\/[^/]*$/, "")
            if (selected_compute() === computer && path && directory && (path === directory || path.startsWith(directory + "/"))) this.changed()
        })
        if (this.auto) queueMicrotask(() => this.start())
    }
    subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener) }
    notify(): void { for (const listener of this.listeners) listener() }
    private changed(): void { clearTimeout(this.timer); if (this.auto) this.timer = setTimeout(() => this.start(), 600) }
    update(owner: desk_window): void {
        if (owner.path !== this.source_path) return
        this.owner = owner
        const next = [owner.file, latest_bytes(owner), owner.collection_revision, owner.path]
        if (this.fingerprint.length && next.some((value, index) => value !== this.fingerprint[index])) this.changed()
        this.fingerprint = next
        this.capture()
    }
    private capture(): void {
        const entries = this.project ? collection_entries(this.owner).filter(entry => entry.mime !== "inode/directory") : [{ name: this.owner.name || "main.py", file: this.owner.file!, mime: this.owner.mime }]
        const bytes = !this.project ? latest_bytes(this.owner) : undefined
        this.files = entries.map(entry => ({ name: entry.name, mime: entry.mime, file: bytes ? new Blob([new Uint8Array(bytes)], { type: entry.mime }) : entry.file }))
    }
    set_auto(value: boolean): void { this.auto = value; if (!value) clearTimeout(this.timer); this.notify() }
    displays(): Program_Display[] { return this.frame?.displays() ?? [] }
    get evaluate(): ((code: string) => void) | undefined { return this.language === "html" ? code => this.frame?.evaluate(code) : undefined }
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
        ++this.revision; clearTimeout(this.timer); this.controller?.abort(); this.frame?.stop(); this.frame = undefined
        if (this.process) kill(this.process.pid)
        const run = this.store.runs(this.key).at(-1)
        if (run && ["setup", "compile", "running"].includes(run.phase)) { run.phase = "stopped"; this.store.update_run(this.key, run); if (!replacing) this.notify() }
    }
    start(): void {
        this.stop(true)
        const revision = this.revision, controller = this.controller = new AbortController(), signal = controller.signal
        const run: Program_Run = { id: crypto.randomUUID(), time: Date.now(), phase: "setup" }
        this.store.update_run(this.key, run); this.notify()
        void this.execute(run, signal).catch(error => { if (revision === this.revision && !signal.aborted) { this.log(run, String(error), true); this.phase(run, "error") } })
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
    private async execute(run: Program_Run, signal: AbortSignal): Promise<void> {
        await filesystem_initialized(); await computes_initialized(); signal.throwIfAborted()
        const root = compute_filesystem(this.computer)
        if (!root) throw new Error("Program computer is unavailable")
        const fs = make_fs(() => [], 1000, root), directory = `/tmp/program-${run.id}`
        await fs.mkdir(directory)
        try {
            const entries = this.files.map(file => ({ ...file }))
            if (!entries.length || entries.some(entry => !entry.file)) throw new Error("Add source files to the Codebase")
            const entry = this.project ? entrypoint(entries.map(entry => entry.name)) : entries[0].name
            this.language = language_of(entry) || "unsupported"; this.notify()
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
                this.frame = await html_program(entries, entry, signal, (message, error) => this.log(run, message + "\n", error), failed => this.phase(run, failed ? "error" : "running"))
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
