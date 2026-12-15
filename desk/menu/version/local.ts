/** Adapt the selected virtual repository to a read-only Git filesystem. */
import { resolve } from "../../fs/vfs.ts"
import { load_children, type file_handle } from "../../fs/opfs.ts"
import { can_browse, can_read } from "../../fs/permissions.ts"
import type { FsClient } from "isomorphic-git"
import type { History_Commit } from "../../../shared/repo/history.ts"
import { site_root, site_url } from "../../site/root.ts"

let reader: Promise<typeof import("./local_history.ts")> | null = null
export async function local_history(directory: string): Promise<History_Commit[]> {
    const root = directory.replace(/\/$/, "") + "/.git"
    const node = async (path: string) => {
        if (path !== root && !path.startsWith(root + "/") || path.split("/").some(part => part === "..")) throw Object.assign(new Error("EACCES"), { code: "EACCES" })
        const found = await resolve(path)
        if (!found) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" })
        if (found.kind === "dir" ? !can_browse(found) : !can_read(found)) throw Object.assign(new Error("EACCES"), { code: "EACCES" })
        return found
    }
    const denied = async () => { throw Object.assign(new Error("EROFS"), { code: "EROFS" }) }
    const stat = async (path: string) => { const found = await node(path); return { isFile: () => found.kind === "file", isDirectory: () => found.kind === "dir", isSymbolicLink: () => false } }
    const fs: FsClient = { promises: {
        readFile: async (path: string, options?: { encoding?: string } | string) => {
            const found = await node(path)
            if (found.kind !== "file") throw Object.assign(new Error("EISDIR"), { code: "EISDIR" })
            const file = await (found.handle as file_handle).getFile()
            return (typeof options === "string" ? options : options?.encoding) ? file.text() : new Uint8Array(await file.arrayBuffer())
        },
        readdir: async (path: string) => { const found = await node(path); if (found.kind !== "dir") throw Object.assign(new Error("ENOTDIR"), { code: "ENOTDIR" }); await load_children(found); return found.children?.map(child => child.name) || [] },
        stat, lstat: stat, writeFile: denied, unlink: denied, mkdir: denied, rmdir: denied, symlink: denied,
        readlink: async () => { throw Object.assign(new Error("EINVAL"), { code: "EINVAL" }) },
    } }
    reader ??= fetch(site_url("/assets/git-history.json"), { cache: "no-cache" }).then(async response => {
        if (!response.ok) throw new Error("Repository reader unavailable")
        const { module } = await response.json(), url = new URL(site_url(module), location.href)
        if (url.origin !== location.origin || !url.pathname.startsWith(new URL("assets/runtime/git_history.", site_root()).pathname)) throw new Error("Invalid repository reader")
        return import(url.href)
    }).catch(error => { reader = null; throw error })
    return (await reader).read_local_history(fs, directory)
}
