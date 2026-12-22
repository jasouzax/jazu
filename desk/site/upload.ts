/* Chunked owner uploads: each chunk fits the editor transport's request limit. */
import type { Editor_Command } from "../../shared/content/editor.ts"

export type Editor_Client = (input: Editor_Command) => Promise<any>
const chunk = 256 * 1024

export async function upload_file(command: Editor_Client, file: Blob, progress?: (done: number) => void): Promise<string> {
    if (file.size > 64 * 1024 * 1024) throw new Error("Uploads are limited to 64 MiB")
    const upload = crypto.randomUUID()
    let offset = 0
    do {
        const bytes = new Uint8Array(await file.slice(offset, offset + chunk).arrayBuffer())
        let binary = ""
        for (let at = 0; at < bytes.length; at += 32768) binary += String.fromCharCode(...bytes.subarray(at, at + 32768))
        await command({ action: "upload", path: "/", lang: "en", upload, offset, data: btoa(binary) })
        offset += bytes.length
        progress?.(file.size ? offset / file.size : 1)
    } while (offset < file.size)
    return upload
}
