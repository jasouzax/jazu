/* Existing CLI watch behavior, owned by its step. */
import { join } from "node:path"
import { watch } from "node:fs"
import { show, run_build } from "../action/make.ts"
import type { flags } from "../cli/config.ts"
import { source_root } from "../../engine/build/source.ts"

// Local date and time, e.g. 2026-12-15 14:03:22
const stamp = (): string => `[${new Date().toLocaleString("sv")}]`

export async function watch_command(root: string, flags: flags): Promise<void> {
    if (!flags.skip_make) {
        const started = Date.now()
        await run_build(root, { ...flags, dev: true }, false)
        console.log(`${stamp()} initial build done in ${Date.now() - started}ms - live`)
    }
    const pending = new Set<string>()
    let timer: NodeJS.Timeout | undefined
    let running = false
    let again = false
    const rebuild = async (): Promise<void> => {
        if (running) { again = true; return }
        running = true
        try {
            do {
                again = false
                const files = [...pending]
                pending.clear()
                const shown = files.length > 6 ? `${files.slice(0, 6).join(", ")} (+${files.length - 6} more)` : files.join(", ")
                console.log(`${stamp()} changed: ${shown || "(unknown file)"} - rebuilding`)
                const started = Date.now()
                show(await run_build(root, { ...flags, dev: true }, false))
                console.log(`${stamp()} rebuilt in ${Date.now() - started}ms - live`)
            } while (again)
        }
        catch (error) {
            console.error(`${stamp()} build failed: ${error instanceof Error ? error.message : error}`)
        }
        finally { running = false }
    }
    // label is the watched folder, so the log shows e.g. desk/site/spa.ts rather than just spa.ts
    const changed = (label: string) => (_event: string, name: string | Buffer | null) => {
        const rel = name ? join(label, String(name)).replaceAll("\\", "/") : label
        if (rel.endsWith(".jazu-desktop.json") || rel.includes("/.cache/") || rel.startsWith(".cache/")) return
        pending.add(rel)
        clearTimeout(timer)
        timer = setTimeout(() => void rebuild(), 150)
    }
    watch(join(root, "content"), { recursive: true }, changed("content"))
    for (const name of ["engine", "desk", "shared"]) watch(join(source_root, name), { recursive: true }, changed(name))
    watch(join(root, "config.json"), changed("config.json"))
    console.log(`${stamp()} watching content/, engine/, desk/, shared/ and config.json (restart watch after engine changes)`)
    return
}
