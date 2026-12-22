/* The input menu's services: on-screen keyboard, numpad mouse and the running input method. */
import { app, clipboard, ClipboardItem, desktopCapturer, globalShortcut, Notification, screen, type BrowserWindow, type WebContents } from "electron"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Native_Input } from "../../../shared/host/desktop.ts"
import { command } from "../wm/command.ts"
import { pointer } from "../session.ts"
import { mouse_grid } from "./grid.ts"
import { page_injector, x11_injector, type Injector } from "./inject.ts"
import { input_methods, set_input_method } from "./method.ts"

export function input_service(window: BrowserWindow, session: boolean) {
    const page = page_injector(window), x11 = session ? x11_injector(command) : null
    const area = () => session ? screen.getPrimaryDisplay().bounds : window.getContentBounds()
    const grid = mouse_grid(window, x11 ?? page, session, area)
    let enabled = true, native = ""
    // In a session, the last other application the pointer entered receives typing until a JAZU page is clicked.
    if (session) {
        const own = String(window.getNativeWindowHandle().readUInt32LE(0))
        pointer.hovered = id => { if (id !== own) native = id }
    }
    const type = async (run: (target: Injector) => unknown) => {
        if (x11 && native) {
            try { await command("xdotool", ["windowfocus", native]); await run(x11); return }
            catch { native = "" } // the application has closed
        }
        await run(page)
    }

    const shortcut = (contents: WebContents) => contents.on("before-input-event", (event, input) => {
        if (enabled && input.type === "keyDown" && !input.isAutoRepeat && input.control && input.alt && input.code === "KeyG" && contents.getTitle() !== "JAZU input") { event.preventDefault(); grid.toggle() }
    })
    const created = (_event: Electron.Event, contents: WebContents) => { shortcut(contents) }
    const register = () => { if (session && !globalShortcut.register("Control+Alt+G", () => grid.toggle())) console.warn("Ctrl+Alt+G is taken") }
    if (session) register()
    else { shortcut(window.webContents); app.on("web-contents-created", created) }
    window.once("closed", () => { grid.stop(); app.removeListener("web-contents-created", created); if (session) globalShortcut.unregister("Control+Alt+G") })

    return {
        async state(): Promise<Native_Input> { return { grid: enabled, methods: await input_methods(command) } },
        async set(value: { grid?: boolean, method?: string }): Promise<void> {
            if (value.grid !== undefined && value.grid !== enabled) {
                enabled = value.grid
                if (enabled) register(); else { grid.stop(); if (session) globalShortcut.unregister("Control+Alt+G") }
            }
            if (value.method !== undefined) await set_input_method(command, value.method)
        },
        focus_page() { native = ""; page.page() },
        key: (key: string, modifiers: string[]) => type(target => target.key(key, modifiers)),
        text: (value: string) => type(target => target.text(value)),
        /** The primary screen goes to the clipboard and the Pictures folder. */
        async screenshot(): Promise<void> {
            const display = screen.getPrimaryDisplay(), scale = display.scaleFactor
            const [source] = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) } })
            if (!source || source.thumbnail.isEmpty()) throw new Error("The screen could not be captured")
            const file = join(app.getPath("pictures"), `screenshot-${new Date().toISOString().replace(/[:.]/g, "-")}.png`)
            const png = new Uint8Array(source.thumbnail.toPNG())
            await mkdir(app.getPath("pictures"), { recursive: true })
            await writeFile(file, png)
            await clipboard.write([new ClipboardItem({ "image/png": new Blob([png], { type: "image/png" }) })])
            if (Notification.isSupported()) new Notification({ title: "Screenshot saved", body: file }).show()
        }
    }
}
