/*
 * Packed Chrome extensions (.crx): the archive inside a CRX header, unpacked into a folder Electron can load.
 *
 * Entities
 *   crx_archive   returns the ZIP part of a CRX2 or CRX3 file; the signature and key are not checked (installs come from the owner)
 *   unpack_crx    writes the archive's files into a new folder, refusing any path that leaves it
 *
 * Limits
 *   Only CRX versions 2 and 3 are read. Entry limits come from the existing ZIP reader (src/server/editor/zip.ts).
 */
import { mkdir, writeFile } from "node:fs/promises"
import * as path from "node:path"
import { unzip } from "../editor/zip.ts"

export function crx_archive(bytes: Buffer): Buffer {
    if (bytes.length < 12 || bytes.toString("latin1", 0, 4) !== "Cr24") throw new Error("Not a CRX extension")
    const version = bytes.readUInt32LE(4)
    let start: number
    if (version === 2) start = 16 + bytes.readUInt32LE(8) + bytes.readUInt32LE(12)
    else if (version === 3) start = 12 + bytes.readUInt32LE(8)
    else throw new Error(`Unsupported CRX version ${version}`)
    if (start >= bytes.length) throw new Error("CRX has no archive")
    return bytes.subarray(start)
}

export async function unpack_crx(bytes: Buffer, destination: string): Promise<void> {
    const files = unzip(crx_archive(bytes))
    await mkdir(destination, { recursive: true })
    const root = path.resolve(destination)
    for (const [name, content] of files) {
        if (name.endsWith("/")) continue
        const target = path.resolve(root, name)
        if (path.isAbsolute(name) || (target !== root && !target.startsWith(root + path.sep))) throw new Error(`CRX entry leaves its folder: ${name}`)
        await mkdir(path.dirname(target), { recursive: true })
        await writeFile(target, content)
    }
}
