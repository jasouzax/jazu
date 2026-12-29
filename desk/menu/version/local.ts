/** Adapt the selected virtual repository to a read-only Git filesystem. */
import { resolve, make_fs } from "../../fs/vfs.ts"
import { git_filesystem } from "../../fs/git.ts"
import { can_browse, can_read } from "../../fs/permissions.ts"
import type { History_Commit } from "../../../shared/repo/history.ts"
import { load_git_tools } from "../../fs/git_runtime.ts"

export async function local_history(directory: string): Promise<History_Commit[]> {
    const root = directory.replace(/\/$/, "") + "/.git"
    const node = async (path: string) => {
        if (path !== root && !path.startsWith(root + "/") || path.split("/").some(part => part === "..")) throw Object.assign(new Error("EACCES"), { code: "EACCES" })
        const found = await resolve(path)
        if (!found) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" })
        if (found.kind === "dir" ? !can_browse(found) : !can_read(found)) throw Object.assign(new Error("EACCES"), { code: "EACCES" })
        return found
    }
    const source = make_fs(() => [])
    const fs = git_filesystem({ ...source,
        stat: async path => { await node(path); return source.stat(path) },
        list: async path => { await node(path); return source.list(path) },
        read: async path => { await node(path); return source.read(path) },
        read_bytes: async path => { await node(path); return source.read_bytes!(path) },
    }, root)
    return (await load_git_tools()).read_local_history(fs, directory)
}
