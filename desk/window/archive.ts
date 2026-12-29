/** Bounded ZIP/TAR inspection. Members download individually; archive paths never become VFS paths. */
import { crc32 } from "./folder/files.ts"
export type Archive_Member = { name: string, size: number, read(): Promise<Blob> }
const limit = 128 * 1024 * 1024
export function archive_members(bytes: Uint8Array, zip: boolean): Archive_Member[] {
    if (bytes.length > limit) throw new Error("Archive exceeds 128 MiB")
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), decoder = new TextDecoder(), members: Archive_Member[] = []
    const slice = (offset: number, size: number) => {
        if (!Number.isSafeInteger(size) || size < 0 || offset < 0 || offset + size > bytes.length) throw new Error("Invalid archive bounds")
        return bytes.subarray(offset, offset + size)
    }
    const add = (member: Archive_Member) => {
        if (members.length >= 10000 || member.size > limit) throw new Error("Archive exceeds member limits")
        members.push(member)
    }
    if (zip) {
        let end = bytes.length - 22
        while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--
        if (end < 0 || end < bytes.length - 65557) throw new Error("ZIP directory is missing")
        if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) throw new Error("Multi-volume ZIP is unsupported")
        const count = view.getUint16(end + 10, true)
        let offset = view.getUint32(end + 16, true)
        for (let index = 0; index < count; index++) {
            slice(offset, 46)
            if (view.getUint32(offset, true) !== 0x02014b50) throw new Error("Invalid ZIP directory")
            const flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true), checksum = view.getUint32(offset + 16, true), compressed = view.getUint32(offset + 20, true), size = view.getUint32(offset + 24, true)
            const length = view.getUint16(offset + 28, true), extra = view.getUint16(offset + 30, true), comment = view.getUint16(offset + 32, true), local = view.getUint32(offset + 42, true)
            const name = decoder.decode(slice(offset + 46, length))
            offset += 46 + length + extra + comment
            if (flags & 1 || ![0, 8].includes(method)) throw new Error("Encrypted or unsupported ZIP compression")
            slice(local, 30)
            if (view.getUint32(local, true) !== 0x04034b50) throw new Error("Invalid ZIP member")
            const data = slice(local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true), compressed)
            add({ name, size, read: async () => {
                let output = data
                if (method === 8) {
                    const reader = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader()
                    const chunks: Uint8Array[] = []; let total = 0
                    try {
                        while (true) {
                            const next = await reader.read(); if (next.done) break
                            total += next.value.length
                            if (total > size || total > limit) throw new Error("ZIP member exceeds declared size")
                            chunks.push(next.value)
                        }
                    } finally { await reader.cancel() }
                    output = new Uint8Array(total); let position = 0
                    for (const chunk of chunks) { output.set(chunk, position); position += chunk.length }
                }
                if (output.length !== size || crc32(output) !== checksum) throw new Error("ZIP member checksum mismatch")
                return new Blob([new Uint8Array(output)])
            } })
        }
    } else {
        const field = (offset: number, size: number) => decoder.decode(slice(offset, size)).replace(/\0.*$/s, "").trim()
        for (let offset = 0; offset + 512 <= bytes.length;) {
            const header = slice(offset, 512)
            if (header.every(byte => byte === 0)) break
            const size = parseInt(field(offset + 124, 12) || "0", 8), expected = parseInt(field(offset + 148, 8), 8)
            const checksum = header.reduce((sum, byte, index) => sum + (index >= 148 && index < 156 ? 32 : byte), 0)
            if (checksum !== expected) throw new Error("Invalid TAR checksum")
            const name = [field(offset + 345, 155), field(offset, 100)].filter(Boolean).join("/"), type = header[156]
            const data = slice(offset + 512, size)
            if (type === 0 || type === 48 || type === 53) add({ name: name + (type === 53 && !name.endsWith("/") ? "/" : ""), size, read: async () => new Blob([new Uint8Array(data)]) })
            else throw new Error("Unsupported TAR member type")
            offset += 512 + Math.ceil(size / 512) * 512
        }
    }
    return members
}
export function archive_body(file: Blob, zip: boolean, signal: AbortSignal, items_label: string): HTMLElement {
    const root = document.createElement("div"), status = document.createElement("p"), list = document.createElement("ul")
    root.className = "desk_wbox_body_folder"; status.setAttribute("role", "status"); root.append(status, list)
    void (async () => { if (file.size > limit) throw new Error("Archive exceeds 128 MiB"); return file.arrayBuffer() })().then(buffer => {
        if (signal.aborted) return
        const members = archive_members(new Uint8Array(buffer), zip)
        status.textContent = `${members.length} ${items_label}`
        for (const member of members) {
            const row = document.createElement("li"), button = document.createElement("button")
            button.type = "button"; button.textContent = `${member.name} (${member.size} B)`; button.disabled = member.name.endsWith("/")
            button.addEventListener("click", async () => {
                button.disabled = true
                try {
                    const blob = await member.read(); if (signal.aborted) return
                    const url = URL.createObjectURL(blob), link = document.createElement("a")
                    link.href = url; link.download = member.name.replace(/\\/g, "/").split("/").pop() || "file"; link.click()
                    setTimeout(() => URL.revokeObjectURL(url), 30000)
                } catch (error) { status.textContent = String(error) }
                finally { button.disabled = false }
            }, { signal }); row.append(button); list.append(row)
        }
    }).catch(error => { if (!signal.aborted) status.textContent = String(error) })
    return root
}
