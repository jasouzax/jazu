/* Numpad mouse: a 3x3 grid that zooms toward a point. Lines are thin windows, so no compositor is needed. */
import { BrowserWindow, type Rectangle } from "electron"
import type { Injector, Mouse_Button } from "./inject.ts"
import { cell } from "./cell.ts"
import { pointer } from "../session.ts"

const buttons: Record<string, Mouse_Button> = { NumpadDecimal: "left", NumpadEnter: "right", NumpadMultiply: "middle" }
const whole = (r: Rectangle): Rectangle => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })

export function mouse_grid(window: BrowserWindow, inject: Injector, session: boolean, area: () => Rectangle) {
    let lines: BrowserWindow[] = [], badge: BrowserWindow | null = null, stack: Rectangle[] = []
    let idle: ReturnType<typeof setTimeout> | undefined, queue = Promise.resolve()
    const held = new Set<Mouse_Button>(), clicked = new Map<Mouse_Button, number>()
    // Injected events run in the order the keys arrived.
    const run = (action: () => unknown) => { queue = queue.then(async () => { await action() }).catch(error => console.warn("Mouse grid:", error instanceof Error ? error.message : error)) }
    const center = () => { const r = stack.at(-1)!; return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } }
    const thin = (focusable: boolean, html: string) => {
        const box = new BrowserWindow({ show: false, frame: false, resizable: false, thickFrame: false, hasShadow: false, skipTaskbar: true, alwaysOnTop: true, focusable, minWidth: 1, minHeight: 1, title: "JAZU input", backgroundColor: "#00e5ff", ...(session ? {} : { parent: window }), webPreferences: { sandbox: true } })
        void box.loadURL(`data:text/html,${encodeURIComponent(`<title>JAZU input</title>${html}`)}`)
        return box
    }
    const draw = () => {
        const r = whole(stack.at(-1)!), at = (start: number, size: number, step: number) => Math.round(start + size * step / 3) - (step === 3 ? 2 : 0)
        lines.forEach((line, index) => {
            const step = index % 4
            line.setBounds(index < 4 ? { x: at(r.x, r.width, step), y: r.y, width: 2, height: Math.max(2, r.height) } : { x: r.x, y: at(r.y, r.height, step), width: Math.max(2, r.width), height: 2 })
            line.showInactive(); line.moveTop()
        })
    }
    const stop = () => {
        if (!badge) return
        clearTimeout(idle)
        const closing = badge; badge = null
        for (const button of held) { const at = center(); run(() => inject.button(at, button, false, 1)) }
        held.clear()
        for (const box of [...lines, closing]) if (!box.isDestroyed()) box.destroy()
        lines = []; run(() => { pointer.paused = false; inject.settle?.() })
    }
    const rest = () => { clearTimeout(idle); if (!held.size) idle = setTimeout(stop, 2000) }
    const key = (input: Electron.Input) => {
        if (input.code === "Escape") return stop()
        if (!input.code.startsWith("Numpad")) return
        const down = input.type === "keyDown", button = buttons[input.code], digit = /^Numpad(\d)$/.exec(input.code)?.[1]
        clearTimeout(idle)
        if (button && !input.isAutoRepeat) {
            const at = center(), now = Date.now()
            // A second press soon after the first is a double click.
            const count = down && now - (clicked.get(button) ?? 0) < 600 ? 2 : 1
            if (down) { held.add(button); clicked.set(button, count === 2 ? 0 : now) } else held.delete(button)
            run(() => inject.button(at, button, down, count))
        } else if (down && digit !== undefined && !input.isAutoRepeat) {
            if (digit === "0") { if (stack.length > 1) stack.pop() }
            else if (stack.at(-1)!.width > 6) stack.push(cell(stack.at(-1)!, Number(digit)))
            const at = center(), dragging = [...held][0]
            draw(); run(() => inject.move(at, dragging))
        } else if (down && (input.code === "NumpadAdd" || input.code === "NumpadSubtract")) {
            const at = center(); run(() => inject.scroll(at, input.code === "NumpadAdd" ? "down" : "up"))
        }
        rest()
    }
    const start = () => {
        if (badge) return stop()
        const bounds = area()
        stack = [bounds]; pointer.paused = true
        lines = Array.from({ length: 8 }, () => thin(false, "<body style='margin:0;background:#00e5ff'>"))
        const box = badge = thin(true, "<body style='margin:0;background:#00e5ff;font:14px sans-serif;text-align:center;line-height:28px'>Mouse grid · Esc")
        box.setBounds({ x: Math.round(bounds.x + bounds.width / 2 - 90), y: bounds.y, width: 180, height: 28 })
        box.webContents.on("before-input-event", (_event, input) => key(input))
        // Without a window manager a click may move focus away; outside a session leaving JAZU ends the grid.
        box.on("blur", () => { setTimeout(() => {
            if (badge !== box) return
            if (session || BrowserWindow.getFocusedWindow()) box.focus(); else stop()
        }, 100) })
        box.once("ready-to-show", () => { if (badge === box) { draw(); box.show(); box.focus() } })
    }
    return { toggle: start, stop }
}
