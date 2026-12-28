/* Desktop RPC remains in Electron's main process; only the owning top-level localhost frame may call it. */
import { clipboard, screen, type BrowserWindow } from "electron"
import { project_rectangle } from "../wm/projection.ts"
import { homedir, userInfo } from "node:os"
import { hostname } from "node:os"
import { access } from "node:fs/promises"
import { parse_desktop_request, type Desktop_Info } from "../../../shared/host/desktop.ts"
import { create_host_fs, host_layout, type Host_Fs } from "../../../shared/host/computer.ts"
import { Window_Manager, detect_wm } from "../wm.ts"
import { Native_IO } from "../io.ts"
import { command } from "../wm/command.ts"
import { network_status, sound_status } from "../io/system.ts"
import { list_apps, launch_app } from "../io/apps.ts"
import { battery_status, power, devices_status, bluetooth, drive } from "../io/devices.ts"
import { session_bridge } from "../io/bridge.ts"
import { input_service } from "../input/index.ts"
import { browser_request } from "../browser.ts"

export function desktop_service(window: BrowserWindow, host: Host_Fs = create_host_fs(host_layout(process.platform, process.env.JAZU_APP_ROOT)), agent = false, bridge_script?: string): (request: unknown) => Promise<unknown> {
    const wm = process.platform === "linux" ? detect_wm() : null
    const manager = wm ? new Window_Manager(wm) : null, io = new Native_IO()
    const restore_native = () => manager?.restore_visibility().catch(error => console.error("Native desktop:", error))
    window.webContents.on("did-start-navigation", details => { if (details.isMainFrame && !details.isSameDocument) { io.audio.dispose(); void restore_native() } })
    window.webContents.on("render-process-gone", () => { io.audio.dispose(); void restore_native() })
    let releasing_native = false
    const bridge = wm === "bare" && bridge_script ? session_bridge(bridge_script) : null
    window.once("closed", () => bridge?.dispose())
    const input = bridge_script ? input_service(window, wm === "bare") : null
    window.on("close", event => {
        io.audio.dispose()
        if (!manager?.has_hidden || releasing_native) return
        event.preventDefault(); releasing_native = true
        void restore_native()?.finally(() => { if (!window.isDestroyed()) window.close() })
    })
    const x11 = wm === "x11" || wm === "i3" || wm === "bare"
    const own_window = (item: import("../../../shared/host/desktop.ts").Native_Window) => {
        if (!x11) return item.title === window.getTitle()
        const handle = window.getNativeWindowHandle(), id = item.handle ?? item.id
        return handle.length >= 4 && /^0x[\da-f]+$/i.test(id) && BigInt(id) === BigInt(handle.readUInt32LE(0))
    }
    const info = async (): Promise<Desktop_Info> => {
        const layout = host.layout, computer = layout.kind === "computer"
        if (layout.kind === "directory") await access(layout.root)
        let home = "/"
        try { home = host.virtual(homedir()) } catch { /* the home directory is outside a confined root */ }
        return {
            platform: process.platform, home, root: layout.kind === "directory" ? layout.root : "", user: userInfo().username, wm,
            audio: process.platform === "linux", audio_capture: process.platform === "linux",
            input: process.platform === "linux" && !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY || process.env.SWAYSOCK || process.env.HYPRLAND_INSTANCE_SIGNATURE),
            layout: host.layout.kind, drives: computer ? await host.drives() : [], hostname: hostname(), shell: process.platform === "win32" ? "cmd" : "shell", views: true, agent, session: wm === "bare"
        }
    }
    return async (value: unknown) => {
        const request = parse_desktop_request(value)
        if (wm !== "bare" && /^(apps|launch|power|devices|bluetooth|drive|session|network)/.test(request.op)) throw new Error("Available only when JAZU is the desktop")
        switch (request.op) {
            case "browser_read": case "browser_change": return browser_request(request)
            case "browser_install": {
                if (!request.folder) throw new Error("Select an extension folder")
                const result = await host.fs({ op: "stat", path: request.folder })
                if (result.op !== "stat" || result.stat.kind !== "dir") throw new Error("Select an extension folder")
                return browser_request({ ...request, folder: host.native(request.folder) })
            }
            case "input": return input?.state()
            case "input_set": await input?.set(request); return {}
            case "input_focus": input?.focus_page(); return {}
            case "input_key": await input?.key(request.key, request.modifiers); return {}
            case "input_text": await input?.text(request.text); return {}
            case "input_screenshot": await input?.screenshot(); return {}
            case "apps": return list_apps()
            case "launch": await launch_app(request.id); return {}
            case "battery": return process.platform === "linux" ? battery_status() : null
            case "power": await power(command, request.action); return {}
            case "devices": return devices_status(command)
            case "bluetooth": await bluetooth(command, request); return {}
            case "drive": await drive(command, request.action, request.path); return {}
            case "session_state": return bridge?.state() ?? { notices: [], icons: [] }
            case "session_act": bridge?.act(request.kind, request.id); return {}
            case "environment": return { session: process.env.JAZU_GUI_SESSION === "1" }
            case "info": return info()
            case "fs": return host.fs(request.request)
            case "drives": return host.drives()
            case "clipboard_read": return { text: await clipboard.readText() }
            case "clipboard_write": await clipboard.writeText(request.text); return {}
            case "volume": return io.volume(request.level, request.muted)
            case "network": return network_status(command)
            case "network_wifi": await command("nmcli", ["radio", "wifi", request.enabled ? "on" : "off"]); return {}
            case "network_up": await command("nmcli", ["--wait", "12", "connection", "up", "uuid", request.uuid], 13000); return {}
            case "network_join": await command("nmcli", ["--wait", "12", "device", "wifi", "connect", request.ssid, ...(request.password ? ["password", request.password] : [])], 13000); return {}
            case "sound": return sound_status(command)
            case "sound_set": {
                const node = request.target === "output" ? "@DEFAULT_AUDIO_SINK@" : "@DEFAULT_AUDIO_SOURCE@"
                if (request.device !== undefined) await command("wpctl", ["set-default", String(request.device)])
                if (request.level !== undefined) await command("wpctl", ["set-volume", node, String(request.level)])
                if (request.muted !== undefined) await command("wpctl", ["set-mute", node, request.muted ? "1" : "0"])
                return {}
            }
            case "key": await io.key(request.key); return {}
            case "audio_start":
                if (process.platform !== "linux") throw new Error("Native audio capture requires PipeWire on Linux")
                return io.audio.start(request.source)
            case "audio_read": return io.audio.read(request.id)
            case "audio_stop": io.audio.stop(request.id); return {}
            case "windows": return manager ? (await manager.windows()).filter(item => !own_window(item)) : []
            default: {
                if (!manager) throw new Error("No supported window manager is available")
                // Reject stale window IDs, and never manipulate the desktop's own frame through this interface.
                const windows = await manager.windows(), target = windows.find(item => item.id === request.id)
                if (!target || own_window(target)) throw new Error("The native window is no longer available")
                if (request.op === "window_visible") await manager.visible(request.id, request.visible)
                else if (request.op === "project") {
                    const viewport = window.getContentBounds(), scale = x11 ? screen.getDisplayMatching(viewport).scaleFactor : 1
                    const own = windows.find(own_window), outer = window.getBounds()
                    if (x11 && !own) throw new Error("Cannot locate the desktop's native viewport")
                    const client = own ? await manager.client_origin(own) : undefined
                    const origin = client ? { x: client.x + (viewport.x - outer.x) * scale, y: client.y + (viewport.y - outer.y) * scale } : undefined
                    await manager.act("place", request.id, project_rectangle(request.rect, viewport, window.webContents.getZoomFactor(), scale, origin))
                } else await manager.act(request.op, request.id, request.op === "place" ? request.rect : undefined)
                return {}
            }
        }
    }
}
