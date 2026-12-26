/*
 * JSON record file in a user data directory: the shared persistence for browser history and downloads.
 *
 * Entities
 *   Record_File   serializes reads and changes, then rewrites the whole file atomically after every change
 *
 * Limits
 *   A file that cannot be read or parsed, or holds an invalid record, throws instead of being replaced,
 *   so saved records are never discarded silently. Only the newest `limit` records are kept.
 */
import { promises as fs } from "node:fs"
import * as path from "node:path"

export class Record_File<T> {
    readonly #file: string
    readonly #valid: (value: unknown) => value is T
    readonly #limit: number
    #items: T[] | null = null
    #saving: Promise<void> = Promise.resolve()

    constructor(directory: string, name: string, valid: (value: unknown) => value is T, limit: number) {
        this.#file = path.join(directory, name)
        this.#valid = valid
        this.#limit = limit
    }

    async all(): Promise<T[]> {
        return this.#enqueue(async () => {
            this.#items ??= await this.#read()
            return structuredClone(this.#items)
        })
    }

    // `change` receives a copy and returns the new list; the saved list is trimmed to the limit
    async update(change: (items: T[]) => T[]): Promise<T[]> {
        return this.#enqueue(async () => {
            this.#items ??= await this.#read()
            const next = structuredClone(change(structuredClone(this.#items)).slice(-this.#limit))
            if (!next.every(this.#valid)) throw new Error(`${this.#file} holds an invalid record`)
            await this.#write(next)
            this.#items = next
            return structuredClone(next)
        })
    }

    // Queue the entire read/modify/write transaction, so overlapping visits cannot write stale snapshots.
    // A failed operation is still rejected to its caller; subsequent operations may retry against the last confirmed list.
    #enqueue<Value>(operation: () => Promise<Value>): Promise<Value> {
        const run = this.#saving.then(operation)
        this.#saving = run.then(() => {}, () => {})
        return run
    }

    async #read(): Promise<T[]> {
        let text: string
        try { text = await fs.readFile(this.#file, "utf8") }
        catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error }
        const parsed: unknown = JSON.parse(text)
        if (!Array.isArray(parsed)) throw new Error(`${this.#file} does not hold a list`)
        for (const item of parsed) if (!this.#valid(item)) throw new Error(`${this.#file} holds an invalid record`)
        return parsed as T[]
    }

    async #write(items: T[]): Promise<void> {
        await fs.mkdir(path.dirname(this.#file), { recursive: true })
        const temporary = `${this.#file}.tmp`
        await fs.writeFile(temporary, JSON.stringify(items))
        await fs.rename(temporary, this.#file)
    }
}
