import { available_name } from "../folder/files.ts"

export type Collection_Entry = { id?: string, file: Blob, name: string, mime: string }
export type Collection_Edit = { name?: string, deleted?: boolean }
export type Collection_Files = {
    uploads?: Collection_Entry[], collection_extra?: Collection_Entry[],
    collection_edits?: Record<string, Collection_Edit>, collection_directory?: string,
}
const starters = new WeakMap<Collection_Files, { key: string, name: string, file: Blob }>()
/** Only an untouched, volatile preset can be displaced by the first real project. */
export function seed_entries(files: Collection_Files, entry: Collection_Entry): void {
    if (files.uploads?.length) return
    files.uploads = [entry]
    starters.set(files, { key: entry_key(entry), name: entry.name, file: entry.file })
}
export const entry_key = (entry: Collection_Entry): string => entry.id || entry.name
export const entry_name = (entry: Collection_Entry): string => entry.name.split("/").at(-1)!
export const entry_directory = (entry: Collection_Entry): string => entry.name.includes("/") ? entry.name.slice(0, entry.name.lastIndexOf("/")) : ""
export const is_directory = (entry: Collection_Entry): boolean => entry.mime === "inode/directory"
export const valid_name = (name: string): boolean => Boolean(name) && name.length <= 255 && !/[\\/\x00-\x1f\x7f]/.test(name) && ![".", ".."].includes(name)
export const valid_path = (name: string): boolean => name.length <= 4096 && name.split("/").every(valid_name)

export function edited_entries(files: Collection_Files, derived: Collection_Entry[]): Collection_Entry[] {
    const folders = derived.filter(is_directory).filter(entry => files.collection_edits?.[entry_key(entry)]).sort((a, b) => b.name.length - a.name.length)
    const occupied = new Set((files.collection_extra ?? []).map(entry => entry.name)), resolved_folders = new Map<string, string>()
    return [...derived.flatMap(entry => {
        const edit = files.collection_edits?.[entry_key(entry)]
        if (edit?.deleted || folders.some(folder => files.collection_edits?.[entry_key(folder)]?.deleted && entry.name.startsWith(folder.name + "/"))) return []
        const folder = folders.find(folder => entry.name.startsWith(folder.name + "/"))
        const inherited = folder && files.collection_edits?.[entry_key(folder)]?.name
        const parent = [...resolved_folders].filter(([path]) => entry.name.startsWith(path + "/")).sort(([a], [b]) => b.length - a.length)[0]
        const name = available_name(edit?.name ?? (parent ? parent[1] + entry.name.slice(parent[0].length) : inherited ? inherited + entry.name.slice(folder!.name.length) : entry.name), occupied)
        occupied.add(name); if (is_directory(entry)) resolved_folders.set(entry.name, name)
        return [{ ...entry, name }]
    }), ...(files.collection_extra ?? [])]
}

export function selected_entries(entries: Collection_Entry[], keys: ReadonlySet<string>): Collection_Entry[] {
    const folders = entries.filter(entry => keys.has(entry_key(entry)) && is_directory(entry))
    return entries.filter(entry => keys.has(entry_key(entry)) || folders.some(folder => entry.name.startsWith(folder.name + "/")))
}

function change_entry(files: Collection_Files, entry: Collection_Entry, edit: Collection_Edit): void {
    for (const field of ["uploads", "collection_extra"] as const) {
        const entries = files[field]
        if (!entries?.some(candidate => entry_key(candidate) === entry_key(entry))) continue
        files[field] = entries.flatMap(candidate => entry_key(candidate) !== entry_key(entry) ? [candidate] : edit.deleted ? [] : [{ ...candidate, name: edit.name ?? candidate.name }])
        return
    }
    files.collection_edits = { ...files.collection_edits, [entry_key(entry)]: { ...files.collection_edits?.[entry_key(entry)], ...edit } }
}

export function rename_entry(files: Collection_Files, entries: Collection_Entry[], entry: Collection_Entry, name: string): void {
    if (!valid_name(name)) throw new Error("files_bad_name")
    const directory = entry_directory(entry), path = directory ? `${directory}/${name}` : name
    if (entries.some(candidate => candidate.name === path && entry_key(candidate) !== entry_key(entry))) throw new Error("files_exists")
    for (const candidate of selected_entries(entries, new Set([entry_key(entry)]))) {
        change_entry(files, candidate, { name: candidate === entry ? path : path + candidate.name.slice(entry.name.length) })
    }
}

export function delete_entries(files: Collection_Files, entries: Collection_Entry[], keys: ReadonlySet<string>): void {
    for (const entry of selected_entries(entries, keys)) change_entry(files, entry, { deleted: true })
}

export function append_entries(files: Collection_Files, entries: Collection_Entry[], incoming: Collection_Entry[], options: { directory?: string, replace_starter?: boolean } = {}): void {
    const directory = options.directory ?? files.collection_directory ?? "", starter = starters.get(files)
    const replacing = incoming.length && options.replace_starter && starter && files.uploads?.some(entry => entry_key(entry) === starter.key) && entries.some(entry => entry_key(entry) === starter.key && entry.name === starter.name && entry.file === starter.file) ? starter : undefined
    const occupied = new Set(entries.filter(entry => entry_key(entry) !== replacing?.key).map(entry => entry.name)), renamed = new Map<string, string>()
    const added = incoming.map(entry => {
        if (!valid_path(entry.name)) throw new Error("files_bad_name")
        let relative = entry.name
        for (const [previous, next] of renamed) if (relative.startsWith(previous + "/")) { relative = next + relative.slice(previous.length); break }
        const requested = directory ? `${directory}/${relative}` : relative
        const name = available_name(requested, occupied); occupied.add(name)
        if (is_directory(entry)) renamed.set(entry.name, directory ? name.slice(directory.length + 1) : name)
        return { ...entry, id: crypto.randomUUID(), name }
    })
    if (files.uploads) files.uploads = [...files.uploads.filter(entry => entry_key(entry) !== replacing?.key), ...added]
    else files.collection_extra = [...(files.collection_extra ?? []), ...added]
    if (replacing) starters.delete(files)
}
