/** Minimal bounded ZIP reader for uploaded packages: stored and deflated entries only; no links, encryption or traversal. */
import { inflateRawSync } from "node:zlib"

const max_files = 2000, max_bytes = 128 * 1024 * 1024

export function unzip(bytes: Buffer): Map<string, Buffer> {
    let end = bytes.length - 22
    while (end >= 0 && bytes.length - end <= 22 + 65535 && bytes.readUInt32LE(end) !== 0x06054b50) end--
    if (end < 0 || bytes.readUInt32LE(end) !== 0x06054b50) throw new Error("Not a ZIP archive")
    const count = bytes.readUInt16LE(end + 10)
    let at = bytes.readUInt32LE(end + 16), total = 0
    if (count > max_files) throw new Error("The archive has too many files")
    const files = new Map<string, Buffer>(), seen = new Set<string>()
    for (let index = 0; index < count; index++) {
        if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) throw new Error("Damaged ZIP archive")
        const flags = bytes.readUInt16LE(at + 8), method = bytes.readUInt16LE(at + 10), packed = bytes.readUInt32LE(at + 20), size = bytes.readUInt32LE(at + 24)
        const name_length = bytes.readUInt16LE(at + 28), skip = bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32), mode = bytes.readUInt32LE(at + 38) >>> 16, local = bytes.readUInt32LE(at + 42)
        const name = bytes.subarray(at + 46, at + 46 + name_length).toString("utf8")
        at += 46 + name_length + skip
        if (name.endsWith("/") || name.startsWith("__MACOSX/") || /(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/.test(name)) continue
        if (flags & 1 || (mode & 0o170000) === 0o120000 || ![0, 8].includes(method)) throw new Error(`Unsupported ZIP entry: ${name}`)
        if (/[\\\x00-\x1f:*?"<>|]/.test(name) || name.split("/").some(part => !part || part.startsWith(".") || part === "node_modules")) throw new Error(`Unsafe path in archive: ${name}`)
        if (seen.has(name.toLowerCase())) throw new Error(`Duplicate path in archive: ${name}`)
        seen.add(name.toLowerCase())
        total += size
        if (total > max_bytes || local + 30 > bytes.length) throw new Error("The archive is too large or damaged")
        const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28)
        const data = bytes.subarray(start, start + packed)
        const value = method === 0 ? Buffer.from(data) : inflateRawSync(data, { maxOutputLength: Math.max(size, 1) })
        if (value.length !== size) throw new Error(`Damaged ZIP entry: ${name}`)
        files.set(name, value)
    }
    // Archives made from a folder carry that folder; its name has no meaning here.
    const tops = new Set([...files.keys()].map(name => name.includes("/") ? name.slice(0, name.indexOf("/")) : ""))
    if (tops.size === 1 && !tops.has("")) return new Map([...files].map(([name, value]) => [name.slice(name.indexOf("/") + 1), value]))
    return files
}
