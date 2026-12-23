/*
 * Browsing history of one computer's user data (`history.json` in that directory).
 *
 * Entities
 *   History_Store   records visits to web pages, lists and searches them, removes entries
 *
 * Rules
 *   Only http and https pages are recorded; browser:// pages and files are not history.
 *   A reload or a repeated visit to the same page within a minute updates the newest entry instead of adding one.
 */
import { randomUUID } from "node:crypto"
import { Record_File } from "./records.ts"

export type History_Entry = { id: string, url: string, title: string, visited: number }

export const max_history = 5000
const same_visit_ms = 60_000

export function is_web_url(url: string): boolean {
    try { const { protocol } = new URL(url); return protocol === "http:" || protocol === "https:" }
    catch { return false }
}

function is_entry(value: unknown): value is History_Entry {
    const entry = value as History_Entry
    return typeof value === "object" && value !== null && typeof entry.id === "string" && typeof entry.url === "string"
        && typeof entry.title === "string" && typeof entry.visited === "number"
}

export class History_Store {
    readonly #records: Record_File<History_Entry>

    constructor(directory: string, limit = max_history) {
        this.#records = new Record_File(directory, "history.json", is_entry, limit)
    }

    async visit(url: string, title = "", now = Date.now()): Promise<History_Entry | null> {
        if (!is_web_url(url)) return null
        const items = await this.#records.update(list => {
            const last = list[list.length - 1]
            if (last && last.url === url && now - last.visited < same_visit_ms) return [...list.slice(0, -1), { ...last, title: title || last.title, visited: now }]
            return [...list, { id: randomUUID(), url, title, visited: now }]
        })
        return items[items.length - 1]
    }

    // Newest first; an empty query lists everything, otherwise URL and title are matched without case
    async list(query = ""): Promise<History_Entry[]> {
        const needle = query.trim().toLowerCase()
        return (await this.#records.all()).filter(entry => !needle || entry.url.toLowerCase().includes(needle) || entry.title.toLowerCase().includes(needle)).reverse()
    }

    async remove(id: string): Promise<void> {
        await this.#records.update(list => list.filter(entry => entry.id !== id))
    }

    async clear(): Promise<void> {
        await this.#records.update(() => [])
    }
}
