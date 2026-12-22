/* A bare X server (startx with no window manager): the desktop itself lists and places top-level windows. */
import type { Native_Rect, Native_Window } from "../../../shared/host/desktop.ts"
import type { Command } from "./command.ts"

export function bare_children(tree: string): Native_Window[] {
    // Unnamed helper windows and windows without WM_CLASS are not applications.
    return tree.split("\n").flatMap(line => {
        const match = /^\s+(0x[\da-f]+) (?:"(.*)"|\(has no name\)): \((?:"(?:[^"]*)" "([^"]*)")\)\s+(\d+)x(\d+)[+-]-?\d+[+-]-?\d+\s+\+(-?\d+)\+(-?\d+)/i.exec(line)
        return match && match[2] !== "JAZU input" && +match[4] > 1 && +match[5] > 1 ? [{ id: match[1], title: match[2] ?? "", app: match[3], width: +match[4], height: +match[5], x: +match[6], y: +match[7] }] : []
    })
}

export class Bare_Manager {
    constructor(readonly run: Command, readonly hidden: ReadonlyMap<string, string> = new Map()) {}
    async windows(): Promise<Native_Window[]> {
        const candidates = bare_children(await this.run("xwininfo", ["-root", "-children"])).slice(0, 128)
        const listed = await Promise.all(candidates.map(async item => {
            // A window may close between the listing and this query.
            const detail = await this.run("xwininfo", ["-id", item.id]).catch(() => "")
            const shown = detail.includes("IsViewable") || this.hidden.has(item.id) && detail.includes("IsUnMapped")
            // Override-redirect windows are menus and tooltips; they place themselves.
            return shown && /Override Redirect State: no/.test(detail) ? item : null
        }))
        return listed.filter(item => item !== null)
    }
    async act(action: "place" | "focus" | "window_close", id: string, rect?: Native_Rect): Promise<void> {
        if (action === "place") {
            await this.run("xdotool", ["windowmove", id, String(rect!.x), String(rect!.y)])
            await this.run("xdotool", ["windowsize", id, String(rect!.width), String(rect!.height)])
        } else if (action === "focus") {
            await this.run("xdotool", ["windowraise", id])
            await this.run("xdotool", ["windowfocus", id])
        // Without a window manager there is no polite close request; this disconnects the owning client.
        } else await this.run("xkill", ["-id", id])
    }
}
