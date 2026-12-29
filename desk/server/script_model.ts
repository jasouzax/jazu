/*
 * What the log view of an automation script keeps and shows (no DOM).
 *
 * Entities
 *   Log_Store      the log lines of every script the page has heard of, newest last, at most max_log_entries each
 *   log_stamp      "2026-11-19 14:03:09" in the viewer's time zone
 * Scope
 *   Agent sessions mirror replayed history; browser sessions own local history. Views share bounded logs and run snapshots.
 */
import type { Log_Entry, Program_Run } from "../../shared/protocol/wire.ts"

export const max_log_entries = 1000

export class Log_Store {
    readonly #entries = new Map<string, Log_Entry[]>()
    readonly #runs = new Map<string, Program_Run[]>()

    runs(path: string): Program_Run[] { return this.#runs.get(path) ?? [] }
    set_runs(path: string, runs: Program_Run[]): void { this.#runs.set(path, runs.slice(-50).map(run => ({ ...run }))) }
    update_run(path: string, run: Program_Run): void {
        const list = this.#runs.get(path) ?? [], index = list.findIndex(entry => entry.id === run.id)
        if (index < 0) list.push({ ...run }); else list[index] = { ...run }
        this.#runs.set(path, list.slice(-50))
    }

    set(path: string, entries: Log_Entry[]): void { this.#entries.set(path, entries.slice(-max_log_entries)) }

    add(path: string, entry: Log_Entry): void {
        const list = this.#entries.get(path) ?? []
        // a replayed history and a live line can overlap by one: the id says it is the same line
        if (list.length && list[list.length - 1].id >= entry.id && list.some(known => known.id === entry.id)) return
        list.push(entry)
        if (list.length > max_log_entries) list.shift()
        this.#entries.set(path, list)
    }

    clear(path: string): void { this.#entries.delete(path); this.#runs.delete(path) }

    get(path: string, errors_only = false): Log_Entry[] {
        const list = this.#entries.get(path) ?? []
        return errors_only ? list.filter(entry => entry.level === "error") : list
    }

}

export function log_stamp(time: number, zone_offset_minutes = -new Date(time).getTimezoneOffset()): string {
    const shifted = new Date(time + zone_offset_minutes * 60_000)
    return shifted.toISOString().slice(0, 19).replace("T", " ")
}
