/* Session-mode header tray: network, clock/calendar and sound. */
import type { Desktop_Request, Native_Network, Native_Sound } from "../../shared/host/desktop.ts"
import { native_text } from "./text.ts"

type Request = <T>(value: Desktop_Request) => Promise<T>
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag); node.textContent = text; return node
}
function button(text: string, action: () => void): HTMLButtonElement {
    const node = element("button", text); node.type = "button"; node.addEventListener("click", action); return node
}

export function native_tray(request: Request): { element: HTMLElement, dispose(): void } {
    const root = element("div"); root.className = "desk_tray"
    const language = document.documentElement.lang || undefined
    const failure = (menu: HTMLElement, error: unknown) => {
        const note = element("p", error instanceof Error ? error.message : native_text("unavailable")); note.setAttribute("role", "alert"); menu.prepend(note)
    }
    const dropdown = (label: string, render: (menu: HTMLElement) => void) => {
        const box = element("details"), title = element("summary", label), menu = element("div")
        menu.className = "desk_tray_menu"; box.append(title, menu); root.append(box)
        box.addEventListener("toggle", () => {
            if (!box.open) return
            for (const other of root.querySelectorAll("details")) if (other !== box) other.open = false
            render(menu)
        })
        return title
    }

    const network = async (menu: HTMLElement): Promise<void> => {
        const run = (value: Desktop_Request) => {
            menu.setAttribute("aria-busy", "true")
            void request(value).then(() => network(menu), error => failure(menu, error)).finally(() => menu.removeAttribute("aria-busy"))
        }
        try {
            const state = await request<Native_Network>({ op: "network" })
            menu.replaceChildren(button(native_text(state.wifi ? "tray_wifi_off" : "tray_wifi_on"), () => run({ op: "network_wifi", enabled: !state.wifi })))
            for (const item of state.devices) menu.append(element("p", `${item.device} · ${item.type} · ${item.connection || item.state}`))
            for (const point of state.access_points) {
                const label = `${point.active ? "✓ " : ""}${point.ssid} · ${point.signal}%${point.secure ? " 🔒" : ""}`
                const saved = state.saved.find(item => item.name === point.ssid && item.type.includes("wireless"))
                menu.append(button(label, () => {
                    if (saved) return run({ op: "network_up", uuid: saved.uuid })
                    if (!point.secure) return run({ op: "network_join", ssid: point.ssid })
                    const password = element("input"); password.type = "password"; password.setAttribute("aria-label", native_text("tray_password")); password.placeholder = native_text("tray_password")
                    const join = () => run({ op: "network_join", ssid: point.ssid, password: password.value })
                    password.addEventListener("keydown", event => { if (event.key === "Enter") join() })
                    menu.replaceChildren(element("p", point.ssid), password, button(native_text("tray_connect"), join)); password.focus()
                }))
            }
            // Wired, VPN and other saved profiles.
            for (const item of state.saved) if (!item.type.includes("wireless")) menu.append(button(item.name, () => run({ op: "network_up", uuid: item.uuid })))
        } catch (error) { menu.replaceChildren(); failure(menu, error) }
    }
    dropdown(native_text("tray_network"), menu => { void network(menu) })

    let month = new Date()
    const calendar = (menu: HTMLElement) => {
        const year = month.getFullYear(), index = month.getMonth(), today = new Date().toDateString()
        const move = (step: number) => { month = new Date(year, index + step, 1); calendar(menu) }
        const grid = element("div"); grid.className = "desk_tray_calendar"
        // 2023-01-01 was a Sunday.
        for (let day = 1; day <= 7; day++) grid.append(element("b", new Date(2023, 0, day).toLocaleDateString(language, { weekday: "narrow" })))
        for (let blank = new Date(year, index, 1).getDay(); blank > 0; blank--) grid.append(element("span"))
        for (let day = 1; day <= new Date(year, index + 1, 0).getDate(); day++) {
            const cell = element("span", String(day)); if (new Date(year, index, day).toDateString() === today) cell.setAttribute("aria-current", "date"); grid.append(cell)
        }
        menu.replaceChildren(element("p", new Date().toLocaleDateString(language, { dateStyle: "full" })), button("‹", () => move(-1)), element("strong", month.toLocaleDateString(language, { year: "numeric", month: "long" })), button("›", () => move(1)), grid)
    }
    const time = dropdown("", menu => { month = new Date(); calendar(menu) })
    const tick = () => { time.textContent = new Date().toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" }) }
    tick()
    const timer = window.setInterval(tick, 1000)

    const sound = async (menu: HTMLElement): Promise<void> => {
        const set = (value: Desktop_Request, redraw = false) => { void request(value).then(() => { if (redraw) return sound(menu) }).catch(error => failure(menu, error)) }
        try {
            const state = await request<Native_Sound>({ op: "sound" })
            menu.replaceChildren()
            for (const [target, devices, title] of [["output", state.outputs, "volume"], ["input", state.inputs, "audio_microphone"]] as const) {
                const group = element("fieldset"); group.append(element("legend", native_text(title))); menu.append(group)
                const current = devices.find(item => item.active) ?? devices[0]
                if (!current) { group.append(element("p", native_text("tray_no_device"))); continue }
                const slider = element("input"); slider.type = "range"; slider.min = "0"; slider.max = "100"; slider.value = String(Math.round(current.level * 100)); slider.setAttribute("aria-label", native_text(title))
                slider.addEventListener("change", () => set({ op: "sound_set", target, level: Number(slider.value) / 100 }))
                group.append(slider, button(native_text(current.muted ? "unmute" : "mute"), () => set({ op: "sound_set", target, muted: !current.muted }, true)))
                for (const device of devices) {
                    const item = button(`${device === current ? "✓ " : ""}${device.name}`, () => set({ op: "sound_set", target, device: device.id }, true))
                    item.setAttribute("aria-pressed", String(device === current)); group.append(item)
                }
            }
        } catch (error) { menu.replaceChildren(); failure(menu, error) }
    }
    dropdown(native_text("volume"), menu => { void sound(menu) })

    // Menus fill asynchronously; tell native window placement to measure them again.
    const resized = new MutationObserver(() => root.dispatchEvent(new Event("toggle")))
    resized.observe(root, { childList: true, subtree: true })
    const close = (event: Event) => {
        if (event instanceof KeyboardEvent ? event.key !== "Escape" : event.composedPath().includes(root)) return
        for (const box of root.querySelectorAll("details")) box.open = false
    }
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", close)
    document.getElementById("head_tray")?.prepend(root)
    return { element: root, dispose: () => { clearInterval(timer); resized.disconnect(); document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); root.remove() } }
}
