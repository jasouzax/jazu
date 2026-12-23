/*
 * Installed extensions of one user data directory (`extensions.json` in that directory).
 *
 * Entities
 *   read_manifest      reads an unpacked folder's manifest.json and accepts only Manifest V3 with a name and version
 *   Extension_Store    the records for one directory: add an unpacked folder, enable or disable, forget; the files are never touched
 *
 * Rules
 *   An extension belongs to the directory it was installed into; another directory never sees it.
 *   Electron forgets loaded extensions on every start, so the enabled paths are loaded again at each boot (enabled_paths).
 *   Packed .crx files are not handled here: Electron's loadExtension does not accept them, so they are unpacked into a folder first.
 *   A record is never dropped by a size limit, because that would forget an installed extension without anyone asking.
 */
import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import * as path from "node:path"
import { Record_File } from "./records.ts"
import { unpack_crx } from "./crx.ts"
import { rm } from "node:fs/promises"

export type Extension_Manifest = { name: string, version: string, manifest_version: 3 }
export type Extension_Record = Extension_Manifest & { id: string, path: string, enabled: boolean, installed: number }

function is_record(value: unknown): value is Extension_Record {
    const record = value as Extension_Record
    return typeof value === "object" && value !== null && typeof record.id === "string" && typeof record.path === "string"
        && typeof record.name === "string" && typeof record.version === "string" && record.manifest_version === 3
        && typeof record.enabled === "boolean" && typeof record.installed === "number"
}

export async function read_manifest(folder: string): Promise<Extension_Manifest> {
    let text: string
    try { text = await fs.readFile(path.join(folder, "manifest.json"), "utf8") }
    catch (error) { throw new Error(`No manifest.json in ${folder}`, { cause: error }) }
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== "object" || parsed === null) throw new Error("manifest.json must hold an object")
    const manifest = parsed as Record<string, unknown>
    if (manifest.manifest_version !== 3) throw new Error(`Only Manifest V3 extensions are supported (this one is version ${String(manifest.manifest_version)})`)
    if (typeof manifest.name !== "string" || !manifest.name.trim()) throw new Error("manifest.json needs a name")
    if (typeof manifest.version !== "string" || !manifest.version.trim()) throw new Error("manifest.json needs a version")
    return { name: manifest.name, version: manifest.version, manifest_version: 3 }
}

export class Extension_Store {
    readonly #directory: string
    readonly #records: Record_File<Extension_Record>

    constructor(directory: string) {
        this.#directory = directory
        this.#records = new Record_File(directory, "extensions.json", is_record, Number.POSITIVE_INFINITY)
    }

    // Unpacks a .crx into this directory's extensions folder, then records it like any unpacked folder. A failed install leaves no folder behind.
    async add_packed(bytes: Buffer, now = Date.now()): Promise<Extension_Record> {
        const folder = path.join(this.#directory, "extensions", randomUUID())
        try {
            await unpack_crx(bytes, folder)
            return await this.add_unpacked(folder, now)
        } catch (error) {
            await rm(folder, { recursive: true, force: true })
            throw error
        }
    }

    async add_unpacked(folder: string, now = Date.now()): Promise<Extension_Record> {
        const resolved = path.resolve(folder)
        const manifest = await read_manifest(resolved)
        const items = await this.#records.update(list => {
            if (list.some(record => record.path === resolved)) throw new Error("This extension is already installed here")
            return [...list, { ...manifest, id: randomUUID(), path: resolved, enabled: true, installed: now }]
        })
        return items[items.length - 1]
    }

    async list(): Promise<Extension_Record[]> {
        return this.#records.all()
    }

    async set_enabled(id: string, enabled: boolean): Promise<void> {
        await this.#records.update(list => {
            if (!list.some(record => record.id === id)) throw new Error("Extension not found")
            return list.map(record => record.id === id ? { ...record, enabled } : record)
        })
    }

    async remove(id: string): Promise<void> {
        await this.#records.update(list => {
            if (!list.some(record => record.id === id)) throw new Error("Extension not found")
            return list.filter(record => record.id !== id)
        })
    }

    // Folders to load at boot; disabled and removed extensions are not returned
    async enabled_paths(): Promise<string[]> {
        return (await this.#records.all()).filter(record => record.enabled).map(record => record.path)
    }
}
