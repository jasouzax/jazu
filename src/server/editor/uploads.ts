/** Chunked owner uploads, held privately until a file or package operation consumes them. */
import { mkdirSync, existsSync, statSync, readFileSync, appendFileSync, writeFileSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"

export const upload_limit = 64 * 1024 * 1024
const day = 24 * 60 * 60 * 1000

export class Uploads {
    directory: string
    constructor(root: string) { this.directory = join(root, ".server", "editor", "uploads") }
    path(user: string, id: unknown): string {
        if (typeof id !== "string" || !/^[a-f0-9-]{16,64}$/.test(id)) throw new Error("Invalid upload")
        return join(this.directory, `${createHash("sha256").update(user).digest("hex").slice(0, 24)}-${id}`)
    }
    add(user: string, id: unknown, offset: unknown, data: unknown): { size: number } {
        const file = this.path(user, id)
        if (typeof data !== "string" || data.length > 500_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || !Number.isSafeInteger(offset) || (offset as number) < 0) throw new Error("Invalid upload chunk")
        mkdirSync(this.directory, { recursive: true, mode: 0o700 })
        if (offset === 0) { this.prune(); writeFileSync(file, "", { mode: 0o600 }) }
        const size = existsSync(file) ? statSync(file).size : -1, bytes = Buffer.from(data, "base64")
        if (size !== offset) throw new Error("Upload chunks arrived out of order; retry the upload")
        if (size + bytes.length > upload_limit) throw new Error("Uploads are limited to 64 MiB")
        appendFileSync(file, bytes)
        return { size: size + bytes.length }
    }
    read(user: string, id: unknown): Buffer {
        const file = this.path(user, id)
        if (!existsSync(file)) throw new Error("Upload expired; choose the file again")
        return readFileSync(file)
    }
    remove(user: string, id: unknown): void { rmSync(this.path(user, id), { force: true }) }
    prune(): void {
        for (const name of readdirSync(this.directory)) {
            const file = join(this.directory, name)
            try { if (Date.now() - statSync(file).mtimeMs > day) rmSync(file, { force: true }) } catch { /* Already gone. */ }
        }
    }
}
