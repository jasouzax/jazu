/* Input method frameworks on Linux: Fcitx 5 or IBus, whichever is running. */
import type { Command } from "../wm/command.ts"

export async function input_methods(run: Command): Promise<{ id: string, name: string, active: boolean }[]> {
    if (process.platform !== "linux") return []
    const fcitx = await run("fcitx5-remote", ["-n"]).then(text => text.trim(), () => "")
    if (fcitx) return [{ id: "fcitx:toggle", name: `Fcitx: ${fcitx}`, active: true }]
    try {
        const current = (await run("ibus", ["engine"])).trim()
        const list = await run("gsettings", ["get", "org.freedesktop.ibus.general", "preload-engines"])
        return [...new Set([current, ...[...list.matchAll(/'([^']+)'/g)].map(match => match[1])])].filter(Boolean).map(name => ({ id: `ibus:${name}`, name, active: name === current }))
    } catch { return [] }
}
export async function set_input_method(run: Command, id: string): Promise<void> {
    if (id === "fcitx:toggle") await run("fcitx5-remote", ["-t"])
    else if (/^ibus:[\w:.+-]+$/.test(id)) await run("ibus", ["engine", id.slice(5)])
}
