/* The input menu's services: on-screen keyboard, numpad mouse and the running input method. */
import { app, BrowserWindow, globalShortcut, ipcMain, screen, type WebContents } from "electron"
import { join } from "node:path"
import type { Native_Input } from "../../../shared/host/desktop.ts"
import { command } from "../wm/command.ts"
import { pointer } from "../session.ts"
import { mouse_grid } from "./grid.ts"
import { page_injector, x11_injector } from "./inject.ts"
import { input_methods, set_input_method } from "./method.ts"

export function input_service(window: BrowserWindow, session: boolean, directory: string) {
    const inject = session ? x11_injector(command) : page_injector(window)
    const area = () => session ? screen.getPrimaryDisplay().bounds : window.getContentBounds()
    const grid = mouse_grid(window, inject, session, area)
    let keyboard: BrowserWindow | null = null, enabled = true, top = false, raise: ReturnType<typeof setInterval> | undefined

    const place = () => {
        const r = area(), width = Math.min(820, r.width), height = Math.min(280, r.height)
        keyboard?.setBounds({ x: r.x + Math.round((r.width - width) / 2), y: top ? r.y : r.y + r.height - height, width, height })
    }
    const close = () => { clearInterval(raise); if (keyboard && !keyboard.isDestroyed()) keyboard.destroy(); keyboard = null; pointer.skip.clear() }
    const show = () => {
        if (keyboard) return
        // Not focusable: typing must stay in whatever the person was using.
        const box = keyboard = new BrowserWindow({ frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true, focusable: false, title: "JAZU input", ...(session ? {} : { parent: window }), webPreferences: { preload: join(directory, "keyboard_preload.cjs"), sandbox: true, contextIsolation: true } })
        place(); void box.loadFile(join(directory, "keyboard.html"))
        if (session) { pointer.skip.add(String(box.getNativeWindowHandle().readUInt32LE(0))); raise = setInterval(() => box.moveTop(), 1000) }
    }
    const receive = (event: Electron.IpcMainEvent, value: any) => {
        if (!keyboard || event.sender !== keyboard.webContents) return
        if (value?.type === "close") return close()
        if (value?.type === "move") { top = !top; return place() }
        const modifiers = Array.isArray(value?.modifiers) ? value.modifiers.filter((item: unknown) => ["shift", "control", "alt", "meta"].includes(item as string)) : []
        if (value?.type === "key" && typeof value.key === "string" && /^(?:[ -~]|Backspace|Enter|Tab|Escape|Left|Right|Up|Down)$/.test(value.key)) void Promise.resolve(inject.key(value.key, modifiers)).catch(error => console.warn("On-screen keyboard:", error.message))
    }
    ipcMain.on("jazu-keyboard", receive)

    const shortcut = (contents: WebContents) => contents.on("before-input-event", (event, input) => {
        if (enabled && input.type === "keyDown" && !input.isAutoRepeat && input.control && input.alt && input.code === "KeyG" && contents.getTitle() !== "JAZU input") { event.preventDefault(); grid.toggle() }
    })
    const created = (_event: Electron.Event, contents: WebContents) => { shortcut(contents) }
    const register = () => { if (session && !globalShortcut.register("Control+Alt+G", () => grid.toggle())) console.warn("Ctrl+Alt+G is taken") }
    if (session) register()
    else { shortcut(window.webContents); app.on("web-contents-created", created) }
    window.once("closed", () => { grid.stop(); close(); ipcMain.removeListener("jazu-keyboard", receive); app.removeListener("web-contents-created", created); if (session) globalShortcut.unregister("Control+Alt+G") })

    return {
        async state(): Promise<Native_Input> { return { keyboard: !!keyboard, grid: enabled, methods: await input_methods(command) } },
        async set(value: { keyboard?: boolean, grid?: boolean, method?: string }): Promise<void> {
            if (value.keyboard !== undefined) value.keyboard ? show() : close()
            if (value.grid !== undefined && value.grid !== enabled) {
                enabled = value.grid
                if (enabled) register(); else { grid.stop(); if (session) globalShortcut.unregister("Control+Alt+G") }
            }
            if (value.method !== undefined) await set_input_method(command, value.method)
        }
    }
}
