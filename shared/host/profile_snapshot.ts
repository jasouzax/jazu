/** Snapshot Chromium storage before opening the destination session. */
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, resolve, sep } from "node:path"
import type { Cookie, CookiesSetDetails } from "electron"

type Profile = { storagePath: string | null, flushStorageData(): void, cookies: { flushStore(): Promise<void>, get(filter: object): Promise<Cookie[]>, set(cookie: CookiesSetDetails): Promise<void> } }
const snapshots = new Map<string, Promise<void>>()
export function snapshot_profile(source: Profile, target: string, open: () => Profile): Promise<void> {
    target = resolve(target)
    const from = source.storagePath && resolve(source.storagePath)
    if (!from || target === from || target.startsWith(from + sep)) return Promise.reject(new Error("Invalid profile snapshot destination"))
    const previous = snapshots.get(target)
    if (previous) return previous
    const job = (async () => {
        const marker = target + ".parent"
        try { await readFile(marker); return } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
        source.flushStorageData(); await source.cookies.flushStore()
        const cookies = await source.cookies.get({})
        await mkdir(dirname(target), { recursive: true })
        // Chromium holds its cookie database exclusively on Windows. Copy cookies through the session API.
        await cp(from, target, { recursive: true, filter: path => !/(?:^|[\\/])(?:LOCK|Singleton[^\\/]*|Cookies(?:-wal|-shm|-journal)?|Cache|Code Cache|GPUCache|DawnCache)$/.test(path) })
        const child = open()
        for (const cookie of cookies) {
            if (!cookie.domain) continue
            await child.cookies.set({ url: `${cookie.secure ? "https" : "http"}://${cookie.domain.replace(/^\./, "")}${cookie.path || "/"}`, name: cookie.name, value: cookie.value, ...(cookie.hostOnly ? {} : { domain: cookie.domain }), path: cookie.path, secure: cookie.secure, httpOnly: cookie.httpOnly, expirationDate: cookie.expirationDate, sameSite: cookie.sameSite })
        }
        await child.cookies.flushStore()
        await writeFile(marker, from)
    })()
    snapshots.set(target, job)
    job.catch(() => snapshots.delete(target))
    return job
}
export function forget_snapshot(target: string): void { snapshots.delete(resolve(target)) }
