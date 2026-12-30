import { build } from "esbuild"
import { join } from "node:path"
import { sha256 } from "../../shared/util.ts"
import type { output_files } from "../style/theme.ts"
import type { site_config } from "../../shared/config.ts"
import { online_route } from "../../shared/offline.ts"
import { offline_html } from "./offline.html.tsx"
import { source_root } from "../build/source.ts"

async function bundle_worker(settings: object): Promise<string> {
    const bundled = await build({ entryPoints: [join(source_root, "desk/site/service_worker.ts")], bundle: true, write: false, format: "iife", minify: true, define: { __PWA__: JSON.stringify(settings) }, logLevel: "silent" })
    return bundled.outputFiles[0].text
}

export type Retained_Asset = { revision: string, bytes: number }
export async function pwa_files(root: string, files: output_files, skipped: Map<string, string | Uint8Array>, config: site_config, expertise_media: Set<string>, retained: Record<string, Retained_Asset> = {}): Promise<void> {
    if (!config.pwa.enabled) {
        // No offline site, but the worker still lets any static host give a page the headers WASM terminals need.
        files.set("service-worker.js", await bundle_worker({ version: "", entries: [], notifications: false, online_prefixes: [], isolation_only: true }))
        return
    }
    files.set("offline.html", offline_html())
    const online_prefixes = ["", ...Object.keys(config.languages).map(lang => `/${lang}`)].flatMap(lang => ["desk", "server", "work"].map(name => `${lang}/${name}`))
    const contents = new Map<string, string | Uint8Array | Retained_Asset>([...Object.entries(retained), ...skipped, ...files])
    const reference = (data: string | Uint8Array | Retained_Asset): data is Retained_Asset => typeof data === "object" && "revision" in data
    const entries = [...contents].filter(([name]) => {
        const path = `/${name}`
        return !name.startsWith("_") && !name.startsWith(".") && !["service-worker.js", "offline.json"].includes(name) && !/^(api\/|.*\.git\/)/.test(name) && !online_route(path, online_prefixes) &&
            !config.pwa.exclude_prefixes.some(prefix => path.startsWith(prefix)) &&
            !(config.pwa.exclude_expertise_media && expertise_media.has(path))
    }).map(([name, data]) => ({ url: `/${name}`, revision: reference(data) ? data.revision : sha256(data) })).sort((a, b) => a.url.localeCompare(b.url))
    // Worker-only/policy updates must not write/delete the active worker's cache on a failed install.
    // Hash the deterministic bundle with an empty version to avoid a circular fingerprint.
    const settings = { version: "", entries, notifications: config.pwa.notifications, online_prefixes }
    const version = settings.version = sha256(await bundle_worker(settings))
    files.set("service-worker.js", await bundle_worker(settings))
    files.set("offline.json", JSON.stringify({ version, files: entries.map(entry => entry.url), bytes: [...contents].filter(([name]) => entries.some(entry => entry.url === `/${name}`)).reduce((sum, [, data]) => sum + (reference(data) ? data.bytes : typeof data === "string" ? Buffer.byteLength(data) : data.byteLength), 0) }))
}
