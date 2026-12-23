/*
 * Reads the enabled extension folders from a directory's extensions.json, for hosts that only load them (the desktop's browser).
 * The file is written by the server's Extension_Store (src/server/browser/extensions.ts); this reader does not write it.
 */
export function enabled_extension_paths(text: string): string[] {
    const parsed: unknown = JSON.parse(text)
    if (!Array.isArray(parsed)) throw new Error("extensions.json does not hold a list")
    return parsed.filter(record => typeof record === "object" && record !== null && (record as { enabled?: unknown }).enabled === true).map(record => {
        const folder = (record as { path?: unknown }).path
        if (typeof folder !== "string") throw new Error("extensions.json holds a record without a path")
        return folder
    })
}
