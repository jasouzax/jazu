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
    const page = (html: string) => `data:text/html;charset=utf-8,${encodeURIComponent(`<title>JAZU input</title>${html}`)}`
    const thin = (focusable: boolean, html: string) => {
        const box = new BrowserWindow({ show: false, frame: false, resizable: false, thickFrame: false, hasShadow: false, skipTaskbar: true, alwaysOnTop: true, focusable, minWidth: 1, minHeight: 1, title: "JAZU input", backgroundColor: "#00e5ff", webPreferences: { sandbox: true } })
        void box.loadURL(page(html))
        return box
    }
    const overlay = () => {
        const box = new BrowserWindow({ ...area(), show: false, frame: false, transparent: true, resizable: false, thickFrame: false, hasShadow: false, skipTaskbar: true, alwaysOnTop: true, title: "JAZU input", parent: window, webPreferences: { sandbox: true } })
        box.setIgnoreMouseEvents(true)
        const line = "position:absolute;background:#00e5ff;box-shadow:0 0 1px #000;"
        void box.loadURL(page(`<body style="margin:0;overflow:hidden;background:transparent"><div id="g" style="position:fixed;outline:1px solid #00e5ff;outline-offset:-1px">${[1, 2].map(n => `<i style="${line}left:${n * 100 / 3}%;top:0;width:1px;height:100%"></i><i style="${line}top:${n * 100 / 3}%;left:0;height:1px;width:100%"></i>`).join("")}</div><div style="position:fixed;top:4px;left:50%;transform:translateX(-50%);padding:2px 8px;background:#00e5ff;color:#000;font:12px sans-serif">Mouse grid · Esc</div>`))
        return box
    }
    const draw = () => {
        if (!session) {
            const r = whole(stack.at(-1)!), origin = stack[0]
            void badge?.webContents.executeJavaScript(`Object.assign(document.getElementById("g").style, { left: "${r.x - origin.x}px", top: "${r.y - origin.y}px", width: "${r.width}px", height: "${r.height}px" })`).catch(() => {})
            return
        }
        const r = whole(stack.at(-1)!), at = (start: number, size: number, step: number) => Math.round(start + size * step / 3) - (step === 3 ? 1 : 0)
        lines.forEach((line, index) => {
            const step = index % 4
            line.setBounds(index < 4 ? { x: at(r.x, r.width, step), y: r.y, width: 1, height: Math.max(1, r.height) } : { x: r.x, y: at(r.y, r.height, step), width: Math.max(1, r.width), height: 1 })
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
        lines = !session ? [] : Array.from({ length: 8 }, () => thin(false, "<body style='margin:0;background:#00e5ff'>"))
        const box = badge = !session ? overlay() : thin(true, "<body style='margin:0;background:#00e5ff;font:14px sans-serif;text-align:center;line-height:28px'>Mouse grid · Esc")
        if (session) box.setBounds({ x: Math.round(bounds.x + bounds.width / 2 - 90), y: bounds.y, width: 180, height: 28 })
        box.webContents.on("before-input-event", (_event, input) => key(input))
        // Without a window manager a click may move focus away; outside a session leaving JAZU ends the grid.
        box.on("blur", () => { setTimeout(() => {
            if (badge !== box) return
            if (session || BrowserWindow.getFocusedWindow()) box.focus(); else stop()
        }, 100) })
        box.webContents.once("did-finish-load", () => { if (badge === box) { box.show(); box.focus(); draw() } })
    }
    return { toggle: start, stop }
}
