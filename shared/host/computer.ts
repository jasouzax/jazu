/*
 * The Host Computer's filesystem: what the desktop shows for the machine it runs on.
 *
 * Entities
 *   Host_Drive        a Windows drive ({ name: "C:", path: "C:\\" }); drives are the children of the computer
 *   Host_Layout       "directory": one real directory is "/" (Linux, macOS, or any system with JAZU_APP_ROOT);
 *                     "computer": Windows without a confinement; "/" lists the drives and "/C:/Users" is C:\Users
 *   windows_native    a virtual path -> a Windows path (null for "/"); windows_virtual is its inverse
 *   find_drives       the drive letters that answer now
 *   host_fs           runs one Fs_Request against a layout
 * Limits
 *   The computer root is read-only. A drive root, like the confined root, cannot be removed, renamed or copied.
 *   Windows names are checked before the OS sees them: no ":" (alternate data streams), no wildcard characters and no DOS device names,
 *   because opening C:\CON would wait for the keyboard instead of failing.
 */
import { homedir } from "node:os"
import { join, parse, resolve } from "node:path"
import * as fs from "node:fs/promises"
import { Fs_Error, confine, handle_fs } from "./fs.ts"
import type { Fs_Entry, Fs_Request, Fs_Result, Fs_Stat } from "../protocol/wire.ts"

export type Host_Drive = { name: string, path: string }
export type Host_Layout = { kind: "directory", root: string } | { kind: "computer" }
export type Run_Fs = (root: string, request: Fs_Request) => Promise<Fs_Result>

const device_names = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
const drive_name = /^[A-Za-z]:$/

export function host_layout(platform: string, confined?: string): Host_Layout {
    if (confined) return { kind: "directory", root: resolve(confined) }
    return platform === "win32" ? { kind: "computer" } : { kind: "directory", root: parse(homedir()).root }
}

function bad(message: string): never { throw new Fs_Error("EINVAL", message) }

// "/C:/Users/me" -> "C:\\Users\\me"; "/" -> null (the computer itself)
export function windows_native(virtual: string): string | null {
    if (typeof virtual !== "string" || !virtual.startsWith("/") || virtual.includes("\\") || virtual.includes("\0")) bad("Expected an absolute desktop filesystem path")
    const parts = virtual.split("/").filter(Boolean)
    if (parts.some(part => part === "." || part === "..")) bad("Relative path segments are not allowed")
    if (!parts.length) return null
    if (!drive_name.test(parts[0])) bad("Open a drive such as /C: first")
    for (const part of parts.slice(1)) {
        if (/[:*?"<>|]/.test(part) || /[\x00-\x1f]/.test(part) || device_names.test(part)) bad("This name is not allowed on Windows")
    }
    return `${parts[0].toUpperCase()}\\${parts.slice(1).join("\\")}`
}

// "C:\\Users\\me" -> "/C:/Users/me"
export function windows_virtual(native: string): string {
    const match = /^([A-Za-z]:)(?:[\\/](.*))?$/.exec(native)
    if (!match) bad("Not a Windows drive path")
    const rest = (match[2] ?? "").split(/[\\/]/).filter(Boolean)
    return "/" + [match[1].toUpperCase(), ...rest].join("/")
}

export type Probe = (path: string) => Promise<boolean>
const real_probe: Probe = async path => { try { await fs.stat(path); return true } catch { return false } }

export async function find_drives(probe: Probe = real_probe, timeout_ms = 750): Promise<Host_Drive[]> {
    const letters = Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index))
    const answers = await Promise.all(letters.map(async letter => {
        const path = `${letter}:\\`
        // A disconnected network drive can stall for seconds; it is simply left out
        let timer: ReturnType<typeof setTimeout> | undefined
        const late = new Promise<boolean>(done => { timer = setTimeout(() => done(false), timeout_ms) })
        const found = await Promise.race([probe(path), late]).finally(() => clearTimeout(timer))
        return found ? { name: `${letter}:`, path } : null
    }))
    return answers.filter((drive): drive is Host_Drive => drive !== null)
}

const trim = (path: string) => path.replace(/[\\/]+$/, "")
const computer_stat: Fs_Stat = { kind: "dir", size: 0, mtime: 0, mode: 0o555, writable: false }

export type Host_Fs = {
    layout: Host_Layout
    fs(request: Fs_Request): Promise<Fs_Result>
    // A native path in the page's vocabulary, for the automation runner (script paths, __dirname)
    native(virtual: string): string
    virtual(native: string): string
    drives(): Promise<Host_Drive[]>
}

export function create_host_fs(layout: Host_Layout, options: { run?: Run_Fs, drives?: () => Promise<Host_Drive[]> } = {}): Host_Fs {
    const run = options.run ?? handle_fs
    const drives = options.drives ?? (() => find_drives())
    const native = (virtual: string): string => {
        if (layout.kind === "computer") {
            const path = windows_native(virtual)
            if (path === null) bad("The computer itself has no path")
            return path
        }
        if (!virtual.startsWith("/") || virtual.includes("\\") || virtual.includes("\0") || virtual.split("/").includes("..")) bad("Expected an absolute desktop filesystem path")
        return join(layout.root, ...virtual.split("/").filter(Boolean))
    }
    const to_virtual = (path: string): string => {
        if (layout.kind === "computer") return windows_virtual(path)
        const root = layout.root.replace(/[\\/]+$/, "")
        if (path === layout.root || path === root) return "/"
        if (!path.startsWith(root)) bad("Outside the desktop filesystem")
        return "/" + path.slice(root.length).split(/[\\/]/).filter(Boolean).join("/")
    }
    const root_of = (path: string): string => layout.kind === "computer" ? path.slice(0, 3) : layout.root
    async function fs_request(request: Fs_Request): Promise<Fs_Result> {
        if (layout.kind === "computer" && windows_native(request.path) === null) {
            if (request.op === "stat") return { op: "stat", stat: computer_stat }
            if (request.op === "list") {
                const entries: Fs_Entry[] = (await drives()).map(drive => ({ name: drive.name, kind: "dir", size: 0, mtime: 0 }))
                return { op: "list", entries }
            }
            throw new Fs_Error("EACCES", "The computer root is read-only")
        }
        const path = native(request.path)
        const target = "to" in request ? { ...request, path, to: native(request.to) } : { ...request, path }
        const root = root_of(path)
        if (["remove", "rename", "copy"].includes(request.op) && trim(path) === trim(root)) throw new Fs_Error("EACCES", "Cannot modify the desktop filesystem root")
        // confine() is exercised here too, so a symlink cannot lead out of a confined root
        if (layout.kind === "directory") await confine(root, path)
        return run(root, target as Fs_Request)
    }
    return { layout, fs: fs_request, native, virtual: to_virtual, drives }
}
