/** Fixed-URL catalogs must revalidate; their referenced fingerprinted files remain immutable. */
import { mime_from_name } from "../mime.ts"

/** HTTP uses the physical suffix; semantic names such as *.auto.js remain JS. */
export function asset_content_type(path: string, fallback = "application/octet-stream"): string {
    const name = path.split(/[?#]/, 1)[0].split(/[/\\]/).at(-1) ?? ""
    const suffix = /\.[^.]+$/.exec(name)?.[0]
    const mime = suffix ? mime_from_name(`asset${suffix}`) : ""
    if (!mime) return fallback
    return ["text/html", "text/plain", "text/markdown"].includes(mime) ? `${mime}; charset=utf-8` : mime
}

export const mutable_asset_paths: readonly string[] = [
    "/assets/wasm/manifest.json", "/assets/pdfjs.json", "/assets/plugins.json",
    "/assets/themes/manifest.json", "/assets/themes/manifest.js", "/assets/fs/public.json",
    "/assets/program-frame.json",
]
export function asset_cache_control(path: string): string {
    return mutable_asset_paths.includes(path) ? "no-cache" : "public, max-age=31536000, immutable"
}
