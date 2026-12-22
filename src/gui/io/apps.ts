/* Installed XDG applications. The page launches by ID only; commands come from the .desktop files. */
import { spawn } from "node:child_process"
import { readdir, readFile, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { join, extname, isAbsolute } from "node:path"
import type { Native_App } from "../../../shared/host/desktop.ts"

export function desktop_entry(source: string): Record<string, string> {
    const entry: Record<string, string> = {}
    let inside = false
    for (const line of source.split("\n")) {
        if (line.startsWith("[")) inside = line.trim() === "[Desktop Entry]"
        else if (inside) { const match = /^([A-Za-z-]+)\s*=\s*(.*)$/.exec(line.trim()); if (match) entry[match[1]] = match[2] }
    }
    return entry
}
/** Exec quoting without a shell; file and URL field codes are dropped. */
export function exec_args(exec: string): string[] {
    return (exec.match(/"(?:\\.|[^"\\])*"|\S+/g) ?? [])
        .map(word => word.startsWith('"') ? word.slice(1, -1).replace(/\\(["`$\\])/g, "$1") : word)
        .filter(word => !/^%[a-zA-Z]$/.test(word)).map(word => word.replaceAll("%%", "%"))
}
const groups: [string, string][] = [["Network", "Internet"], ["AudioVideo", "Multimedia"], ["Development", "Development"], ["Game", "Games"], ["Graphics", "Graphics"], ["Office", "Office"], ["Education", "Education"], ["Science", "Science"], ["Settings", "Settings"], ["System", "System"], ["Utility", "Accessories"]]

const icons = new Map<string, Promise<string | undefined>>()
export function icon_data(name: string): Promise<string | undefined> {
    let found = icons.get(name)
    if (!found) icons.set(name, found = (async () => {
        const roots = [join(homedir(), ".local/share/icons/hicolor"), "/usr/share/icons/hicolor", "/usr/share/icons/Adwaita"]
        const files = isAbsolute(name) ? [name] : /^[\w.+-]+$/.test(name) ? [
            ...roots.flatMap(root => ["48x48", "64x64", "128x128", "scalable"].flatMap(size => ["apps", "status", "devices"].map(kind => join(root, size, kind, name)))),
            join("/usr/share/pixmaps", name)].flatMap(path => [path + ".png", path + ".svg"]) : []
        for (const file of files) try {
            const type = extname(file) === ".svg" ? "svg+xml" : extname(file) === ".png" ? "png" : ""
            if (type && (await stat(file)).size <= 200_000) return `data:image/${type};base64,${(await readFile(file)).toString("base64")}`
        } catch { /* not in this directory */ }
    })())
    return found
}

type Entry = Native_App & { args: string[], terminal: boolean }
async function entries(): Promise<Map<string, Entry>> {
    const found = new Map<string, Entry>(), seen = new Set<string>()
    const directories = [join(homedir(), ".local/share/applications"), "/var/lib/flatpak/exports/share/applications", "/usr/local/share/applications", "/usr/share/applications"]
    for (const directory of directories) for (const file of await readdir(directory).catch(() => [] as string[])) {
        // The first directory wins, so a user's file can hide a system application.
        if (!file.endsWith(".desktop") || seen.has(file)) continue
        seen.add(file)
        const entry = desktop_entry(await readFile(join(directory, file), "utf8").catch(() => ""))
        if (entry.Type !== "Application" || entry.NoDisplay === "true" || entry.Hidden === "true" || !entry.Exec || !entry.Name) continue
        const categories = (entry.Categories ?? "").split(";")
        found.set(file.slice(0, -8), { id: file.slice(0, -8), name: entry.Name, group: groups.find(([key]) => categories.includes(key))?.[1] ?? "Other", icon: entry.Icon, args: exec_args(entry.Exec), terminal: entry.Terminal === "true" })
    }
    return found
}
export async function list_apps(): Promise<Native_App[]> {
    const list = [...(await entries()).values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))
    return Promise.all(list.map(async ({ id, name, group, icon }) => ({ id, name, group, icon: icon ? await icon_data(icon) : undefined })))
}
export async function launch_app(id: string): Promise<void> {
    const entry = (await entries()).get(id)
    if (!entry?.args.length) throw new Error("Application not found")
    const [file, ...args] = entry.terminal ? ["xterm", "-e", ...entry.args] : entry.args
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("JAZU_") && key !== "ELECTRON_RUN_AS_NODE"))
    const child = spawn(file, args, { detached: true, stdio: "ignore", cwd: homedir(), env })
    await new Promise<void>((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject) })
    child.unref()
}
