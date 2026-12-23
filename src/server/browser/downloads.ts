/*
 * Download records of one computer's user data (`downloads.json` in that directory).
 *
 * Entities
 *   Download_Store   remembers finished downloads reported by Web, lists them and forgets records
 *
 * Limits
 *   Removing a record forgets it only; the downloaded file stays where it was saved.
 */
import { randomUUID } from "node:crypto"
import type { download_result } from "./web.ts"
import { Record_File } from "./records.ts"

export type Download_Entry = download_result & { id: string, finished: number }

export const max_downloads = 1000
const states = ["completed", "cancelled", "interrupted"]

function is_entry(value: unknown): value is Download_Entry {
    const entry = value as Download_Entry
    return typeof value === "object" && value !== null && typeof entry.id === "string" && typeof entry.path === "string"
        && typeof entry.filename === "string" && typeof entry.url === "string" && typeof entry.mime_type === "string"
        && typeof entry.size === "number" && states.includes(entry.state) && typeof entry.finished === "number"
}

export class Download_Store {
    readonly #records: Record_File<Download_Entry>

    constructor(directory: string, limit = max_downloads) {
        this.#records = new Record_File(directory, "downloads.json", is_entry, limit)
    }

    async add(result: download_result, now = Date.now()): Promise<Download_Entry> {
        const entry: Download_Entry = { ...result, id: randomUUID(), finished: now }
        const items = await this.#records.update(list => [...list, entry])
        return items[items.length - 1]
    }

    // Newest first
    async list(): Promise<Download_Entry[]> {
        return (await this.#records.all()).reverse()
    }

    async remove(id: string): Promise<void> {
        await this.#records.update(list => list.filter(entry => entry.id !== id))
    }

    async clear(): Promise<void> {
        await this.#records.update(() => [])
    }
}
