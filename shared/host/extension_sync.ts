/*
 * Brings a session's loaded extensions in line with the saved records of its user data directory.
 *
 * Entities
 *   sync_extensions   loads enabled extensions that are not loaded yet and unloads loaded ones whose record is disabled or gone
 *
 * Rules
 *   The records are the source of truth: every extension loaded into a session belongs to its directory's store.
 *   A failed load is reported with its folder; the other extensions still load.
 *   Compared by resolved folder path, so reopening a directory never loads an extension twice.
 *   Shared by the server's browser windows (src/server/browser/web.ts) and the desktop's browser (src/gui/browser.ts).
 */
import * as path from "node:path"

export type Loaded_Extension = { id: string, path: string }
export type Extension_Api = {
    getAllExtensions(): Loaded_Extension[]
    loadExtension(folder: string): Promise<Loaded_Extension>
    removeExtension(id: string): void
}
export type Sync_Result = { loaded: string[], unloaded: string[], failed: string[] }

const pending = new WeakMap<Extension_Api, Promise<unknown>>()
// Native views and automation may share one session. Serialize reconciliation so a late load cannot undo a disable.
export function sync_extensions(api: Extension_Api, enabled: string[], report: (folder: string, error: unknown) => void): Promise<Sync_Result> {
    const previous = pending.get(api) ?? Promise.resolve()
    const job = previous.then(() => reconcile_extensions(api, enabled, report))
    pending.set(api, job.then(() => {}, () => {}))
    return job
}

async function reconcile_extensions(api: Extension_Api, enabled: string[], report: (folder: string, error: unknown) => void): Promise<Sync_Result> {
    const wanted = new Set(enabled.map(folder => path.resolve(folder)))
    const result: Sync_Result = { loaded: [], unloaded: [], failed: [] }
    for (const extension of api.getAllExtensions()) {
        if (wanted.has(path.resolve(extension.path))) continue
        api.removeExtension(extension.id)
        result.unloaded.push(extension.path)
    }
    const present = new Set(api.getAllExtensions().map(extension => path.resolve(extension.path)))
    for (const folder of wanted) {
        if (present.has(folder)) continue
        try { await api.loadExtension(folder); result.loaded.push(folder) }
        catch (error) { result.failed.push(folder); report(folder, error) }
    }
    return result
}
