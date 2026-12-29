/* Write changed output bytes and retain their hashes for cache validation. */
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync, renameSync, rmSync } from "node:fs"
import { randomUUID } from "node:crypto"
import { dirname } from "node:path"
import type { output_files } from "../style/theme.ts"
import { sha256 } from "../../shared/util.ts"
import { output_file } from "../../shared/paths.ts"

const buffer_hashes = new WeakMap<Uint8Array, string>()
function content_hash(content: string | Uint8Array): string {
    if (typeof content === "string") return sha256(content)
    let hash = buffer_hashes.get(content)
    if (!hash) { hash = sha256(content); buffer_hashes.set(content, hash) }
    return hash
}

export function disk_hash(file: string): string | null {
    return existsSync(file) ? sha256(readFileSync(file)) : null
}

export function write_files(out: string, files: output_files, known?: Record<string, string>): { written: string[], hashes: Record<string, string> } {
    const written: string[] = []
    const hashes: Record<string, string> = {}
    const dirs = new Set<string>()
    for (const [name, content] of files) {
        const target = output_file(out, name)
        const hash = content_hash(content)
        hashes[name] = hash
        const size = typeof content === "string" ? Buffer.byteLength(content) : content.byteLength
        if (known?.[`out:${name}`] === hash) {
            // Cached metadata is a hint, not proof: same-size stale/corrupt bytes also break offline revision validation.
            if (existsSync(target) && statSync(target).size === size && disk_hash(target) === hash) continue
        } else if (disk_hash(target) === hash) {
            continue
        }
        const dir = dirname(target)
        if (!dirs.has(dir)) { mkdirSync(dir, { recursive: true }); dirs.add(dir) }
        // Replacing a directory snapshot's hard link must never modify the served inode.
        const temporary = `${target}.${randomUUID()}.tmp`
        try { writeFileSync(temporary, content); renameSync(temporary, target) }
        finally { rmSync(temporary, { force: true }) }
        written.push(name)
    }
    return { written, hashes }
}
