import { io_chunk } from "../../kernel/wasm_protocol.ts"

type RPC = (op: string, args?: any) => any
export function absolute_path(cwd: string, path: string): string {
    const parts: string[] = []
    for (const part of (path.startsWith("/") ? path : `${cwd}/${path}`).split("/")) {
        if (part === "..") parts.pop(); else if (part && part !== ".") parts.push(part)
    }
    return "/" + parts.join("/")
}

/** Keep CPython's library MEMFS, while workspace files use the kernel directly (including remote mounts). */
export function mount_filesystem(FS: any, call: RPC, cwd: string): void {
    const filesystem = (prefix: string) => {
        const path = (node: any): string => node.parent === node ? prefix : absolute_path(path(node.parent), node.name)
        const attrs = (name: string, handle?: number) => {
            const info = handle === undefined ? call("stat", { path: name }) : call("fstat", { handle }), time = new Date(info.mtime || 0)
            return { dev: 1, ino: info.ino, mode: info.mode, nlink: 1, uid: info.uid ?? 1000, gid: info.gid ?? 1000, rdev: 0, size: info.size, atime: time, mtime: time, ctime: time, blksize: 4096, blocks: Math.ceil(info.size / 512) }
        }
        const stream_ops = {
            open(stream: any) { stream.jazu_handle = call("open", { path: path(stream.node), flags: stream.flags }) },
            close(stream: any) { call("close", { handle: stream.jazu_handle }) },
            read(stream: any, buffer: Uint8Array, offset: number, length: number, position: number) {
                call("seek", { handle: stream.jazu_handle, offset: position, whence: 0 })
                let total = 0
                while (total < length) { const bytes = call("read", { handle: stream.jazu_handle, length: Math.min(io_chunk, length - total) }); if (!bytes.length) break; buffer.set(bytes, offset + total); total += bytes.length }
                return total
            },
            write(stream: any, buffer: Uint8Array, offset: number, length: number, position: number) {
                call("seek", { handle: stream.jazu_handle, offset: position, whence: 0 })
                let total = 0
                while (total < length) total += call("write", { handle: stream.jazu_handle, bytes: Array.from(buffer.subarray(offset + total, offset + Math.min(length, total + io_chunk))) })
                return total
            },
            llseek(stream: any, offset: number, whence: number) { return call("seek", { handle: stream.jazu_handle, offset, whence }) },
        }
        const node_ops = {
            getattr: (node: any) => attrs(path(node)),
            setattr(node: any, attr: any) { call("setattr", { path: path(node), mode: attr.mode, size: attr.size, timestamp: attr.timestamp }); if (attr.mode !== undefined) node.mode = attr.mode },
            lookup(parent: any, name: string) { return node(parent, name, attrs(absolute_path(path(parent), name)).mode) },
            mknod(parent: any, name: string, mode: number) { call("create", { path: absolute_path(path(parent), name), mode }); return node(parent, name, mode) },
            readdir: (node: any) => [".", "..", ...call("list", { path: path(node) })],
            unlink: (parent: any, name: string) => call("remove", { path: absolute_path(path(parent), name), directory: false }),
            rmdir: (parent: any, name: string) => call("remove", { path: absolute_path(path(parent), name), directory: true }),
            rename(entry: any, parent: any, name: string) { call("rename", { from: path(entry), to: absolute_path(path(parent), name) }); entry.parent = parent; entry.name = name },
            readlink: (node: any) => call("readlink", { path: path(node) }),
            symlink(parent: any, name: string, target: string) { call("symlink", { path: absolute_path(path(parent), name), target }); return node(parent, name, 0o120777) },
        }
        function node(parent: any, name: string, mode: number): any { const result = FS.createNode(parent, name, mode, 0); result.node_ops = node_ops; result.stream_ops = stream_ops; return result }
        return { mount: () => node(null, "/", 0o40755), node_ops }
    }
    FS.mkdir("/jazu")
    const root = FS.root, local = root.node_ops, remote = filesystem("/")
    root.node_ops = { ...local,
        lookup(parent: any, name: string) { try { return local.lookup(parent, name) } catch (error) { if ((error as any).errno !== 44) throw error; return remote.node_ops.lookup(parent, name) } },
        readdir: (node: any) => [...new Set([...local.readdir(node), ...call("list", { path: "/" })])],
        mknod: remote.node_ops.mknod,
    }
    // Existing runtime directories cannot be shadowed: CPython's stdlib and devices remain available.
    for (const name of call("list", { path: "/" }) as string[]) {
        if (["lib", "usr", "bin", "dev", "proc", "jazu"].includes(name)) continue
        const at = "/" + name
        if ((call("stat", { path: at }).mode & 0o170000) !== 0o40000) continue
        try { FS.lookupPath(at); FS.mount(filesystem(at), {}, at) } catch (error) { if (!(error as any).errno || (error as any).errno !== 44) throw error }
    }
    FS.mount(filesystem("/"), {}, "/jazu")
    FS.chdir(cwd)
    const chdir = FS.chdir.bind(FS)
    FS.chdir = (path: string) => { chdir(path); call("chdir", { path: FS.cwd() }) }
}
