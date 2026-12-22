/* Session mode: this process is the whole desktop because nothing else manages the X display. */
import { command, type Command } from "./wm/command.ts"

export async function detect_session(env: NodeJS.ProcessEnv = process.env, run: Command = command, platform = process.platform): Promise<boolean> {
    if (platform !== "linux" || !env.DISPLAY || env.WAYLAND_DISPLAY || env.SWAYSOCK || env.I3SOCK || env.HYPRLAND_INSTANCE_SIGNATURE) return false
    try { return !(await run("xprop", ["-root", "_NET_SUPPORTING_WM_CHECK"])).includes("window id #") }
    catch (error) { console.warn("Session detection needs xprop:", error instanceof Error ? error.message : error); return false }
}

/** Set while JAZU's own input windows must not move focus. */
export const pointer = { paused: false, skip: new Set<string>(), hovered: (_id: string) => {} }

/** Keyboard focus follows the pointer, since no window manager moves it on click. */
export function follow_pointer(run: Command = command, interval = 250): () => void {
    let last = "", busy = false
    const timer = setInterval(() => {
        if (busy || pointer.paused) return
        busy = true
        void (async () => {
            const id = /^WINDOW=(\d+)$/m.exec(await run("xdotool", ["getmouselocation", "--shell"]))?.[1]
            if (id && id !== last && !pointer.skip.has(id) && !pointer.paused) { await run("xdotool", ["windowfocus", id]); last = id; pointer.hovered(id) }
        })().catch(() => {}).finally(() => { busy = false })
    }, interval)
    timer.unref()
    return () => clearInterval(timer)
}
