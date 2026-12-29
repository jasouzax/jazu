/** Adapt permission-aware kernel filesystems to the installed Git library; callers choose scope and write access. */
import type { PromiseFsClient } from "isomorphic-git"
import type { fs_api } from "../kernel/types.ts"
let stat_revision = Date.now()
export function git_filesystem(source: fs_api, root = "/", writable = false, signal?: AbortSignal): PromiseFsClient {
    const error = (code: string) => Object.assign(new Error(code), { code })
    const path = (value: string) => {
        signal?.throwIfAborted()
        if (!value.startsWith("/") || value.split("/").includes("..") || root !== "/" && value !== root && !value.startsWith(root + "/")) throw error("EACCES")
        return value
    }
    const write = (value: string) => { if (!writable) throw error("EROFS"); return path(value) }
    const stat = async (value: string) => {
        const entry = await source.stat(path(value)); if (!entry) throw error("ENOENT")
        // Kernel stats have no file timestamps. Invalidate Git's stat cache on every observation so same-size edits are hashed.
        const revision = ++stat_revision
        return { isFile: () => entry.kind === "file", isDirectory: () => entry.kind === "dir", isSymbolicLink: () => false, size: entry.size, mode: entry.kind === "dir" ? 0o40755 : 0o100644, mtimeMs: revision, ctimeMs: revision, uid: entry.uid || 0, gid: entry.gid || 0, ino: 0, dev: 0 }
    }
    return { promises: {
        readFile: async (value: string, options?: string | { encoding?: string }) => {
            const file = path(value)
            const entry = await source.stat(file)
            if (!entry) throw error("ENOENT")
            if (entry.kind !== "file") throw error("EISDIR")
            if ((typeof options === "string" ? options : options?.encoding)) return source.read(file)
            if (!source.read_bytes) throw error("ENOTSUP")
            return source.read_bytes(file)
        },
        writeFile: async (value: string, data: Uint8Array | string) => {
            const file = write(value)
            if (!await source.stat(file.slice(0, file.lastIndexOf("/")) || "/")) throw error("ENOENT")
            if (typeof data === "string") return source.write(file, data)
            if (!source.write_bytes) throw error("ENOTSUP")
            return source.write_bytes(file, data)
        },
        readdir: async (value: string) => {
            const file = path(value), entry = await source.stat(file)
            if (!entry) throw error("ENOENT")
            if (entry.kind !== "dir") throw error("ENOTDIR")
            return (await source.list(file)).map(entry => entry.name)
        },
        stat, lstat: stat,
        mkdir: async (value: string) => {
            const file = write(value)
            if (await source.stat(file)) throw error("EEXIST")
            if (!await source.stat(file.slice(0, file.lastIndexOf("/")) || "/")) throw error("ENOENT")
            return source.mkdir(file)
        },
        unlink: async (value: string) => { const file = write(value); if (!await source.stat(file)) throw error("ENOENT"); return source.remove(file) },
        rmdir: async (value: string) => { const file = write(value); if (!await source.stat(file)) throw error("ENOENT"); return source.remove(file) },
        symlink: async () => { throw error("ENOTSUP") }, readlink: async () => { throw error("EINVAL") },
    } }
}
