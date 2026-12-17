/** Copy-on-write directory. Neither reads nor writes expose a writable lower handle.
 * Deletions persist separately from data, so deleting an inherited directory hides its entire subtree.
 */
import type { dir_handle, file_handle } from "./opfs.ts"

const missing = () => new DOMException("Not found", "NotFoundError")
const valid = (name: string) => { if (!name || /[/\\\0]/.test(name) || name === "." || name === "..") throw new DOMException("Invalid name", "TypeError") }
async function optional<T>(read: () => Promise<T>): Promise<T | undefined> {
    try { return await read() } catch (error) { if ((error as DOMException).name === "NotFoundError") return undefined; throw error }
}

export async function overlay_directory(name: string, lower: () => Promise<dir_handle>, upper: dir_handle, metadata: dir_handle): Promise<dir_handle> {
    const record = await optional(() => metadata.getFileHandle("deleted.json"))
    const deleted = new Set<string>(record ? JSON.parse(await (await record.getFile()).text()) : [])
    let saving = Promise.resolve()
    const save = () => {
        const snapshot = JSON.stringify([...deleted])
        saving = saving.catch(() => {}).then(async () => {
            const file = await metadata.getFileHandle("deleted.json", { create: true }), writer = await file.createWritable!()
            await writer.write(snapshot); await writer.close()
        })
        return saving
    }
    const hidden = (path: string) => [...deleted].some(value => path === value || path.startsWith(value + "/"))
    function directory(label: string, path: string): dir_handle {
        const at = async (base: dir_handle, create = false) => {
            for (const part of path.split("/").filter(Boolean)) base = await base.getDirectoryHandle(part, { create })
            return base
        }
        const entries = async () => {
            const result = new Map<string, dir_handle | file_handle>()
            if (!hidden(path)) {
                const base = await optional(async () => at(await lower()))
                if (base) for await (const child of base.values()) if (!hidden(path + "/" + child.name)) result.set(child.name, child)
            }
            const own = await optional(() => at(upper))
            if (own) for await (const child of own.values()) result.set(child.name, child)
            return result
        }
        const handle: dir_handle = {
            kind: "directory", name: label,
            async *values() {
                for (const [name, child] of await entries()) yield child.kind === "directory" ? directory(name, path + "/" + name) : await handle.getFileHandle(name)
            },
            async getDirectoryHandle(name, options) {
                valid(name)
                const child = (await entries()).get(name)
                if (child && child.kind !== "directory") throw new DOMException("Not a directory", "TypeMismatchError")
                if (!child) {
                    if (!options?.create) throw missing()
                    await (await at(upper, true)).getDirectoryHandle(name, { create: true })
                }
                return directory(name, path + "/" + name)
            },
            async getFileHandle(name, options) {
                valid(name)
                const child = (await entries()).get(name)
                if (child && child.kind !== "file") throw new DOMException("Not a file", "TypeMismatchError")
                if (!child && !options?.create) throw missing()
                if (!child) await (await at(upper, true)).getFileHandle(name, { create: true })
                const current = async () => {
                    const own = await optional(async () => (await at(upper)).getFileHandle(name))
                    if (own) return own
                    if (hidden(path + "/" + name)) throw missing()
                    return (await at(await lower())).getFileHandle(name)
                }
                return { kind: "file", name, getFile: async () => (await current()).getFile(),
                    async createWritable(options) {
                        const previous = options?.keepExistingData ? await (await current()).getFile() : undefined
                        const file = await (await at(upper, true)).getFileHandle(name, { create: true })
                        const writer = await file.createWritable!(options)
                        if (previous) await writer.write(previous)
                        return writer
                    },
                }
            },
            async removeEntry(name, options) {
                valid(name)
                const child = (await entries()).get(name)
                if (!child) throw missing()
                if (child.kind === "directory" && !options?.recursive) {
                    for await (const _ of directory(name, path + "/" + name).values()) throw new DOMException("Directory is not empty", "InvalidModificationError")
                }
                deleted.add(path + "/" + name); await save()
                const own = await optional(() => at(upper))
                if (own) await optional(() => own.removeEntry(name, options))
            },
        }
        return handle
    }
    return directory(name, "")
}
