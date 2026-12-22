/* Synthetic mouse and keys: X11 everywhere in a session, otherwise only into JAZU's own pages. Points are screen DIPs. */
import { app, screen, WebContentsView, type BrowserWindow, type WebContents } from "electron"
import type { Command } from "../wm/command.ts"

export type Mouse_Button = "left" | "middle" | "right"
type Point = { x: number, y: number }
export type Injector = {
    move(at: Point, held?: Mouse_Button): unknown
    button(at: Point, button: Mouse_Button, down: boolean, count: number): unknown
    scroll(at: Point, direction: "up" | "down"): unknown
    key(key: string, modifiers: string[]): unknown
    /** Gives the last clicked page the keyboard again. */
    settle?(): void
}

export function x11_injector(run: Command): Injector {
    const number = { left: "1", middle: "2", right: "3" }
    const move = async (at: Point) => {
        const scale = screen.getPrimaryDisplay().scaleFactor
        await run("xdotool", ["mousemove", String(Math.round(at.x * scale)), String(Math.round(at.y * scale))])
    }
    const names: Record<string, string> = { Backspace: "BackSpace", Enter: "Return", Tab: "Tab", Escape: "Escape", Left: "Left", Right: "Right", Up: "Up", Down: "Down" }
    const held: Record<string, string> = { shift: "shift", control: "ctrl", alt: "alt", meta: "super" }
    return {
        move,
        async button(at, button, down) { await move(at); await run("xdotool", [down ? "mousedown" : "mouseup", number[button]]) },
        async scroll(at, direction) { await move(at); await run("xdotool", ["click", direction === "up" ? "4" : "5"]) },
        // A printable ASCII character's X keysym is its code point.
        key: (key, modifiers) => run("xdotool", ["key", [...modifiers.map(item => held[item]), names[key] ?? `0x${key.codePointAt(0)!.toString(16)}`].join("+")])
    }
}

export function page_injector(window: BrowserWindow): Injector {
    let focused: WebContents = window.webContents
    const track = (contents: WebContents) => contents.on("focus", () => { if (contents.getTitle() !== "JAZU input") focused = contents })
    track(window.webContents)
    app.on("web-contents-created", (_event, contents) => track(contents))
    const target = (at: Point) => {
        const area = window.getContentBounds(), x = at.x - area.x, y = at.y - area.y
        for (const child of [...window.contentView.children].reverse()) {
            if (!(child instanceof WebContentsView) || (child as { getVisible?(): boolean }).getVisible?.() === false) continue
            const r = child.getBounds()
            if (x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height) return { contents: child.webContents, x: x - r.x, y: y - r.y }
        }
        return { contents: window.webContents, x, y }
    }
    return {
        move(at, held) { const { contents, x, y } = target(at); contents.sendInputEvent({ type: "mouseMove", x, y, ...(held ? { button: held, modifiers: [`${held}buttondown` as "leftbuttondown"] } : {}) }) },
        button(at, button, down, count) {
            const { contents, x, y } = target(at)
            if (down) { focused = contents; contents.sendInputEvent({ type: "mouseMove", x, y }) }
            contents.sendInputEvent({ type: down ? "mouseDown" : "mouseUp", x, y, button, clickCount: count })
        },
        scroll(at, direction) { const { contents, x, y } = target(at); contents.sendInputEvent({ type: "mouseWheel", x, y, deltaX: 0, deltaY: direction === "up" ? 120 : -120 }) },
        settle() { if (!focused.isDestroyed()) focused.focus() },
        key(key, modifiers) {
            if (focused.isDestroyed()) focused = window.webContents
            const event = { keyCode: key, modifiers: modifiers as Electron.InputEvent["modifiers"] }
            focused.sendInputEvent({ type: "keyDown", ...event })
            if (key.length === 1 && !modifiers.some(item => item !== "shift")) focused.sendInputEvent({ type: "char", ...event })
            focused.sendInputEvent({ type: "keyUp", ...event })
        }
    }
}
