/* Native browser views use the BROWSER runtime's stores, keyed by the actual Chromium session directory.
 * The GUI loads this adapter from its automation bundle; it never imports a server component directly. */
import type { Session, WebContents } from "electron"
import type { Native_Browser_Records, Native_Browser_Options } from "../../../shared/browser/data.ts"
import { download_path } from "./downloads.ts"
import { browser_page_url } from "../../../shared/browser/page_url.ts"
import { sync_extensions } from "../../../shared/host/extension_sync.ts"
import { read_browser_page, change_browser_page } from "./page_data.ts"
import { downloads_for, extensions_for, history_for } from "./records_hub.ts"

export function create_browser_records(options: Native_Browser_Options = {}): Native_Browser_Records {
    const observed = new WeakSet<WebContents>()
    const sessions = new WeakMap<Session, Promise<void>>()
    const pending_downloads = new Set<string>()
    const directory = (profile: Session) => {
        if (!profile.storagePath) throw new Error("Browser records need a persistent profile")
        return profile.storagePath
    }
    const synchronize = async (profile: Session) => {
        const errors: unknown[] = []
        await sync_extensions(profile.extensions, await extensions_for(directory(profile)).enabled_paths(), (_folder, error) => errors.push(error))
        if (errors.length) throw new AggregateError(errors, "Some extensions could not be loaded; check their Electron API compatibility")
    }
    const ready = (profile: Session) => {
        let job = sessions.get(profile)
        if (!job) {
            profile.on("will-download", (_event, item, source) => {
                // Automation Web windows already record their downloads; this adapter owns native views only.
                if (!source || !observed.has(source)) return
                let target: string | undefined
                if (options.download_directory) {
                    try { target = download_path(options.download_directory(), item.getFilename(), pending_downloads); item.setSavePath(target) }
                    catch (error) { if (target) pending_downloads.delete(target); item.cancel(); console.error("Could not choose browser download destination", error); return }
                }
                item.once("done", (_done, state) => {
                    if (target) pending_downloads.delete(target)
                    void downloads_for(directory(profile)).add({ path: item.getSavePath(), filename: item.getFilename(), url: item.getURL(), mime_type: item.getMimeType(), size: item.getReceivedBytes(), state })
                        .catch(error => console.error("Could not save browser download", error))
                })
            })
            job = synchronize(profile)
            sessions.set(profile, job)
        }
        return job
    }
    return {
        observe(contents) {
            if (observed.has(contents)) return ready(contents.session)
            observed.add(contents)
            const visit = () => {
                if (!contents.isDestroyed()) void history_for(directory(contents.session)).visit(contents.getURL(), contents.getTitle())
                    .catch(error => console.error("Could not save browser history", error))
            }
            contents.on("did-navigate", visit)
            contents.on("did-navigate-in-page", (_event, _url, main) => { if (main) visit() })
            contents.on("page-title-updated", visit)
            return ready(contents.session)
        },
        read: (profile, page, query) => read_browser_page(browser_page_url(page), directory(profile), { level: "control" }, query),
        async change(profile, change) {
            await change_browser_page(change, directory(profile), { level: "control" })
            if (change.kind.startsWith("extension_")) await synchronize(profile)
        },
        async install(profile, folder) {
            const store = extensions_for(directory(profile))
            const record = await store.add_unpacked(folder)
            try { await synchronize(profile) }
            catch (error) { await store.remove(record.id); await synchronize(profile); throw error }
        },
        async clear(profile) {
            await history_for(directory(profile)).clear()
            await downloads_for(directory(profile)).clear()
            const store = extensions_for(directory(profile))
            for (const entry of await store.list()) await store.remove(entry.id)
            await synchronize(profile)
        },
    }
}
