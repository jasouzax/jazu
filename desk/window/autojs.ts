/** Automation program adapter. The agent owns execution; views share its mirrored history and policy. */
import type { desk_window } from "../index.ts"
import { text } from "../index.ts"
import { script_key } from "../../shared/host/browser_context.ts"
import { compute_of } from "../host/agent.ts"
import { selected_compute, compute_parent } from "../menu/computes.ts"
import { profile_of } from "../host/views.ts"
import { local_file_path } from "../fs/paths.ts"
import { agent_for } from "../host/context.ts"
import type { Agent_Context } from "../host/agent.ts"
import type { Server_Link } from "../server/link.ts"
import { Log_Store } from "../server/script_model.ts"
import type { Log_Entry, Program_Run, Script_Info } from "../../shared/protocol/wire.ts"
import { auto_site_body } from "./autosite.ts"
import { mount_api_sessions } from "../server/apis.ts"
import { program_view, type Program_Session, type Program_Display } from "./development/view.ts"

const sessions = new WeakMap<Server_Link, Map<string, Auto_Program>>()
const unavailable = new WeakMap<desk_window, Auto_Program>()

class Auto_Program implements Program_Session {
    readonly language = "javascript"
    readonly store = new Log_Store()
    readonly listeners = new Set<() => void>()
    auto = false
    retry = false
    restarting = false
    private supported = false
    reference?: (signal: AbortSignal) => HTMLElement
    constructor(readonly key: string, readonly item: desk_window, readonly agent?: Agent_Context) {
        if (!agent) return
        const { link, windows } = agent
        if (!agent.host) this.reference = signal => {
            const root = document.createElement("details"), caption = document.createElement("summary"), body = document.createElement("div")
            root.className = "server_script_apis"; caption.textContent = text("server_api_title"); root.append(caption, body)
            let release: (() => void) | undefined
            root.addEventListener("toggle", () => { if (root.open && !release && !signal.aborted) release = mount_api_sessions(body, body, () => link.node, key) })
            signal.addEventListener("abort", () => release?.(), { once: true }); return root
        }
        link.on("auto_logs", message => {
            if (message.path !== key) return
            this.store.set(key, (message.entries as Log_Entry[]).map(this.line))
            if (Array.isArray(message.runs)) this.store.set_runs(key, message.runs as Program_Run[])
            this.notify()
        })
        link.on("auto_log", message => { if (message.path === key) { this.store.add(key, this.line(message.entry as Log_Entry)); this.notify() } })
        link.on("auto_status", message => { if (message.path === key) this.status(message as unknown as Script_Info & { runs?: Program_Run[] }) })
        link.on("auto_state", message => { this.supported = message.program_views === true; const value = (message.scripts as Script_Info[]).find(value => value.path === key); if (value) this.status(value); else this.notify() })
        link.on("auto_logs_cleared", message => { if (message.path === key) { const run = this.store.runs(key).at(-1); this.store.clear(key); if (run) this.store.update_run(key, run); this.notify() } })
        link.on("auto_deleted", message => { if (message.path === key) { this.auto = this.retry = false; this.store.clear(key); this.notify() } })
        link.on("auto_error", message => { if (message.path === key) { const run = this.store.runs(key).at(-1); if (run) this.store.add(key, { id: -Date.now(), time: Date.now(), level: "error", text: String(message.message) + "\n", run_id: run.id }); this.notify() } })
        link.on_state(() => this.notify()); windows.on_change(() => this.notify())
        link.send({ t: "auto_state" }); link.send({ t: "auto_logs", path: key })
    }
    private line(entry: Log_Entry): Log_Entry { return { ...entry, text: entry.stream || entry.text.endsWith("\n") ? entry.text : entry.text + "\n" } }
    private status(value: Script_Info & { runs?: Program_Run[] }): void {
        this.auto = !!value.auto_change; this.retry = !!value.restart_on_error
        this.restarting = !!value.restarting
        if (value.runs) this.store.set_runs(this.key, value.runs)
        else if (value.run) this.store.update_run(this.key, value.run)
        this.notify()
    }
    get available(): boolean { return this.supported && !!this.agent?.link.connected && !!this.agent.link.online }
    get can_evaluate(): boolean { const phase = this.store.runs(this.key).at(-1)?.phase; return this.available && (phase === "running" || phase === "success") }
    get problem(): string | undefined { return this.available ? undefined : this.agent?.link.connected && !this.supported ? text("program_host_upgrade") : text("server_offline") }
    subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener) }
    private notify(): void { for (const listener of this.listeners) listener() }
    start(): void { this.agent?.link.send({ t: "auto_start", path: this.key }) }
    stop(): void { this.agent?.link.send({ t: "auto_stop", path: this.key }) }
    clear(): void { this.agent?.link.send({ t: "auto_clear_logs", path: this.key }) }
    set_auto(value: boolean): void { this.agent?.link.send({ t: "auto_options", path: this.key, auto_change: value }) }
    set_retry(value: boolean): void { this.agent?.link.send({ t: "auto_options", path: this.key, restart_on_error: value }) }
    input(data: string): void { this.agent?.link.send({ t: "auto_input", path: this.key, data }) }
    evaluate(code: string): void { this.agent?.link.send({ t: "auto_eval", path: this.key, code }) }
    displays(): Program_Display[] {
        return this.agent?.windows.of_script(this.key).map(info => ({ id: String(info.id), label: info.title || info.url || `#${info.id}`, mount: signal => auto_site_body(this.item, signal, () => { const note = document.createElement("p"); note.textContent = text("server_offline"); return note }, info.id) })) ?? []
    }
}

export function auto_script_body(item: desk_window, signal: AbortSignal, _fallback: () => HTMLElement): HTMLElement {
    const agent = agent_for(item), source = local_file_path(item.path)
    if (!agent || source === null) {
        let session = unavailable.get(item)
        if (!session) { session = new Auto_Program(item.path || item.name, item); unavailable.set(item, session) }
        return program_view(session, signal)
    }
    const computer = compute_of(item, selected_compute), parent = compute_parent(computer)
    const path = script_key(source, { computer: profile_of(computer), parent_computer: parent ? profile_of(parent) ?? "host-computer" : undefined })
    let group = sessions.get(agent.link)
    if (!group) { group = new Map(); sessions.set(agent.link, group) }
    let session = group.get(path)
    if (!session) { session = new Auto_Program(path, item, agent); group.set(path, session) }
    return program_view(session, signal)
}
