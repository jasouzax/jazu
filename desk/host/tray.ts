/* Header tray for the native runtime. The server renders the menus hidden; this fills the ones the runtime offers. */
import type { Desktop_Info, Desktop_Request, Native_Network, Native_Sound, Native_App, Native_Battery, Native_Devices, Native_Session, Native_Input } from "../../shared/host/desktop.ts"
import { native_text } from "./text.ts"
import { screen_keyboard } from "./keyboard.ts"
import { state } from "../index.ts"

type Request = <T>(value: Desktop_Request) => Promise<T>
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag); node.textContent = text; return node
}
function button(text: string, action: () => void, note?: string, image?: string): HTMLButtonElement {
    const node = element("button"), label = element("span", text); node.type = "button"; node.addEventListener("click", action)
    if (image) { const picture = element("img"); picture.src = image; picture.alt = ""; node.append(picture) }
    if (note) label.append(element("small", note))
    node.append(label); return node
}
/** Each entry is one list row of the header menu. */
function show(menu: HTMLElement, ...nodes: Node[]): void {
    menu.replaceChildren(...nodes.map(node => { const row = element("li"); row.append(node); return row }))
    add(menu)
}
function add(menu: HTMLElement, ...nodes: Node[]): void {
    for (const node of nodes) { const row = element("li"); row.append(node); menu.append(row) }
    // Native window placement measures open menus again.
    menu.dispatchEvent(new Event("toggle"))
}

/** Nested tray groups share one accessible disclosure and outlined child list. */
function group(label: string, icon: string): { box: HTMLDetailsElement, body: HTMLUListElement } {
    const box = element("details"), summary = element("summary"), body = element("ul")
    box.className = "desk_tray_group"
    const mark = element("span"); mark.className = "desk_tray_group_icon"; mark.setAttribute("aria-hidden", "true")
    if (icon === "bluetooth") {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path")
        svg.setAttribute("viewBox", "0 0 24 24"); svg.classList.add("tray_glyph")
        path.setAttribute("d", "M11 2V10L6 5L4.6 6.4L10.2 12L4.6 17.6L6 19L11 14V22L18 15L15 12L18 9L11 2M13 6.8L15.2 9L13 11.2V6.8M13 12.8L15.2 15L13 17.2V12.8Z")
        svg.append(path); mark.append(svg)
    } else if (icon === "usb") {
        const glyph = document.querySelector("#head_tray_devices > summary .tray_glyph")
        if (glyph) mark.append(glyph.cloneNode(true))
    } else mark.textContent = state.data?.icons?.[icon] || state.data?.icons?.window || ""
    summary.append(mark, element("span", label)); box.append(summary, body)
    return { box, body }
}

export function native_tray(request: Request, info: Desktop_Info): { dispose(): void } {
    const language = document.documentElement.lang || undefined, linux = info.platform === "linux"
    let battery: Native_Battery | null = null, stopped = false, polling = false
    const published = new Set<string>()
    const keyboard = screen_keyboard(request)
    const offered: Record<string, boolean> = { apps: !!info.session, network: !!info.session, devices: !!info.session, sound: linux, time: true, input: true }
    const failure = (menu: HTMLElement, error: unknown) => {
        const note = element("p", error instanceof Error ? error.message : native_text("unavailable")); note.setAttribute("role", "alert"); add(menu, note)
    }
    // Run an action, then draw the menu again.
    const act = (menu: HTMLElement, value: Desktop_Request, redraw: (menu: HTMLElement) => Promise<void>) => {
        menu.setAttribute("aria-busy", "true")
        void request(value).then(() => redraw(menu)).catch(error => failure(menu, error)).finally(() => menu.removeAttribute("aria-busy"))
    }

    const network = async (menu: HTMLElement): Promise<void> => {
        const run = (value: Desktop_Request) => {
            menu.setAttribute("aria-busy", "true")
            void request(value).then(() => network(menu), error => failure(menu, error)).finally(() => menu.removeAttribute("aria-busy"))
        }
        try {
            const state = await request<Native_Network>({ op: "network" })
            show(menu)
            if (state.wifi_available) add(menu, button(native_text(state.wifi ? "tray_wifi_off" : "tray_wifi_on"), () => run({ op: "network_wifi", enabled: !state.wifi })))
            for (const item of state.devices) menu.append(element("p", `${item.device} · ${item.type} · ${item.connection || item.state}`))
            for (const point of state.access_points) {
                const label = `${point.active ? "✓ " : ""}${point.ssid} · ${point.signal}%${point.secure ? " 🔒" : ""}`
                const saved = state.saved.find(item => item.name === point.ssid && item.type.includes("wireless"))
                menu.append(button(label, () => {
                    if (saved) return run({ op: "network_up", id: saved.id })
                    if (!point.secure) return run({ op: "network_join", ssid: point.ssid, device: state.device })
                    const password = element("input"); password.type = "password"; password.setAttribute("aria-label", native_text("tray_password")); password.placeholder = native_text("tray_password")
                    const join = () => run({ op: "network_join", ssid: point.ssid, password: password.value, device: state.device })
                    password.addEventListener("keydown", event => { if (event.key === "Enter") join() })
                    show(menu, element("p", point.ssid), password, button(native_text("tray_connect"), join)); password.focus()
                }))
            }
            // Wired, VPN and other saved profiles.
            for (const item of state.saved) if (!item.type.includes("wireless") || !state.access_points.some(point => point.ssid === item.name)) menu.append(button(item.name, () => run({ op: "network_up", id: item.id })))
        } catch (error) { show(menu); failure(menu, error) }
    }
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
        show(menu, element("p", new Date().toLocaleDateString(language, { dateStyle: "full" })), button("‹", () => move(-1)), element("strong", month.toLocaleDateString(language, { year: "numeric", month: "long" })), button("›", () => move(1)), grid)
    }
    const sound = async (menu: HTMLElement): Promise<void> => {
        const set = (value: Desktop_Request, redraw = false) => { void request(value).then(() => { if (redraw) return sound(menu) }).catch(error => failure(menu, error)) }
        try {
            const state = await request<Native_Sound>({ op: "sound" })
            show(menu)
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
        } catch (error) { show(menu); failure(menu, error) }
    }

    const apps = async (menu: HTMLElement) => {
        const list = await request<Native_App[]>({ op: "apps" })
        show(menu)
        const icons: Record<string, string> = { Internet: "web", Multimedia: "audio", Development: "code", Games: "window", Graphics: "image", Office: "page", Education: "note", Science: "compute", Settings: "theme", System: "compute", Accessories: "folder", Other: "window" }
        let section: ReturnType<typeof group> | undefined, name = ""
        for (const app of list) {
            if (!section || app.group !== name) { name = app.group; const known = Object.hasOwn(icons, name) ? name : "Other"; section = group(native_text(`group_${known.toLowerCase()}`), icons[known]); add(menu, section.box) }
            add(section.body, button(app.name, () => { void request({ op: "launch", id: app.id }).then(() => { menu.closest("details")!.open = false }, error => failure(menu, error)) }, undefined, app.icon))
        }
    }
    const duration = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
    const power = async (menu: HTMLElement) => {
        show(menu)
        if (battery) {
            const note = battery.state === "Full" ? native_text("tray_full") : battery.minutes === undefined ? battery.state : native_text(battery.state === "Charging" ? "tray_full_in" : "tray_empty_in", { time: duration(battery.minutes) })
            const line = element("p", `${battery.percent}%`); line.append(element("small", note)); add(menu, line)
        }
        if (info.session) for (const action of ["shutdown", "reboot"] as const) {
            const name = native_text(`tray_${action}`)
            add(menu, button(name, () => { if (window.confirm(native_text("tray_confirm", { name }))) void request({ op: "power", action }).catch(error => failure(menu, error)) }))
        }
    }
    const devices = async (menu: HTMLElement): Promise<void> => {
        const state = await request<Native_Devices>({ op: "devices" }), radio = state.bluetooth
        show(menu)
        const bluetooth = group(native_text("tray_bluetooth"), "bluetooth"), disks = group(native_text("tray_disks"), "disk"), usb = group(native_text("tray_usb"), "usb")
        add(menu, bluetooth.box, disks.box, usb.box)
        if (radio) {
            add(bluetooth.body, button(native_text(radio.powered ? "tray_off" : "tray_on"), () => act(menu, { op: "bluetooth", action: radio.powered ? "power_off" : "power_on" }, devices)))
            if (radio.powered) add(bluetooth.body, button(native_text("tray_scan"), () => act(menu, { op: "bluetooth", action: "scan" }, devices)))
            for (const item of radio.devices) add(bluetooth.body, button(`${item.connected ? "✓ " : ""}${item.name}`, () => act(menu, { op: "bluetooth", action: item.connected ? "disconnect" : "connect", address: item.address }, devices)))
        } else add(bluetooth.body, element("p", native_text("tray_no_device")))
        for (const item of state.drives) {
            const section = group(`${item.name} · ${item.size}`, "disk"); add(disks.body, section.box)
            add(section.body, element("p", item.mount || item.path))
            const drive = (action: "mount" | "unmount" | "eject", label: string) => add(section.body, button(native_text(label), () => act(menu, { op: "drive", action, path: item.path }, devices)))
            if (!item.mount) drive("mount", "tray_mount")
            else if (item.detachable) drive("unmount", "tray_unmount")
            if (item.removable && (!item.mount || item.detachable)) drive("eject", "tray_eject")
        }
        if (!state.drives.length) add(disks.body, element("p", native_text("tray_no_device")))
        add(usb.body, ...state.usb.map(name => element("p", name)))
        if (!state.usb.length) add(usb.body, element("p", native_text("tray_no_device")))
    }
    const input = async (menu: HTMLElement): Promise<void> => {
        const state = await request<Native_Input>({ op: "input" })
        const toggle = (label: string, on: boolean, run: () => void, note?: string) => {
            const node = button(native_text(label), run, note)
            node.setAttribute("aria-pressed", String(on)); node.prepend(on ? "✓ " : ""); return node
        }
        show(menu,
            toggle("tray_keyboard", keyboard.shown(), () => {
                try { keyboard.shown() ? keyboard.close() : keyboard.open(); menu.closest("details")!.open = false }
                catch (error) { failure(menu, error) }
            }),
            toggle("tray_grid", state.grid, () => act(menu, { op: "input_set", grid: !state.grid }, input), "Ctrl+Alt+G"))
        for (const item of state.methods) add(menu, button(`${item.active ? "✓ " : ""}${item.name}`, () => act(menu, { op: "input_set", method: item.id }, input)))
        if (!state.methods.length) add(menu, element("p", native_text("tray_no_method")))
    }
    const renders: Record<string, (menu: HTMLElement) => Promise<void>> = { input, apps, network, devices, sound, battery: power, time: async menu => { month = new Date(); calendar(menu) } }
    const opened = (event: Event) => {
        const box = event.target
        if (!(box instanceof HTMLDetailsElement) || !box.open || !box.dataset.tray || !renders[box.dataset.tray]) return
        const menu = box.querySelector<HTMLElement>(":scope > ul")!
        show(menu, element("p", native_text("tray_loading")))
        void renders[box.dataset.tray](menu).catch(error => { show(menu); failure(menu, error) })
    }

    // SPA navigation replaces the header's children, so visibility and labels are applied again each time.
    const paint = () => {
        for (const box of document.querySelectorAll<HTMLElement>("#head_tray > details[data-tray]")) {
            const name = box.dataset.tray!
            if (name !== "notices") box.hidden = !(name === "battery" ? battery || info.session : offered[name])
        }
        const time = document.querySelector("#head_tray_time time")
        if (time) time.textContent = new Date().toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })
    }
    const poll = async () => {
        if (polling) return
        polling = true
        try {
            battery = await request<Native_Battery | null>({ op: "battery" })
            if (info.session) {
                const session = await request<Native_Session>({ op: "session_state" })
                if (stopped) return
                const current = new Set(session.notices.map(item => `os:${item.id}`))
                if (session.error) current.add("os:bridge")
                for (const key of published) if (!current.has(key)) { published.delete(key); document.dispatchEvent(new CustomEvent("jazu:notice-gone", { detail: { key } })) }
                if (session.error && !published.has("os:bridge")) { published.add("os:bridge"); document.dispatchEvent(new CustomEvent("jazu:notice", { detail: { key: "os:bridge", title: "Desktop notifications", body: session.error } })) }
                for (const item of session.notices) {
                    const id = String(item.id)
                    published.add(`os:${id}`)
                    document.dispatchEvent(new CustomEvent("jazu:notice", { detail: { key: `os:${id}`, title: item.title, body: item.body, open: () => request({ op: "session_act", kind: "invoke", id }), dismiss: () => request({ op: "session_act", kind: "close", id }) } }))
                }
                const icons = document.getElementById("head_tray_icons"), key = JSON.stringify(session.icons)
                if (icons && icons.dataset.key !== key) {
                    icons.dataset.key = key
                    icons.replaceChildren(...session.icons.map(item => { const node = button(item.image ? "" : item.title, () => { void request({ op: "session_act", kind: "activate", id: item.id }).catch(console.error) }, undefined, item.image); node.title = item.title; return node }))
                }
            }
        } catch (error) { console.error("System tray:", error) }
        finally { polling = false; if (!stopped) paint() }
    }
    document.addEventListener("toggle", opened, true); document.addEventListener("jazu:page", paint)
    const clock = window.setInterval(paint, 1000), timer = window.setInterval(() => { void poll() }, 3000)
    paint(); void poll()
    return { dispose: () => {
        stopped = true; keyboard.close(); clearInterval(clock); clearInterval(timer)
        document.removeEventListener("toggle", opened, true); document.removeEventListener("jazu:page", paint)
        for (const box of document.querySelectorAll<HTMLElement>("#head_tray > details[data-tray]")) if (box.dataset.tray !== "notices") box.hidden = true
        for (const key of published) document.dispatchEvent(new CustomEvent("jazu:notice-gone", { detail: { key } }))
        document.getElementById("head_tray_icons")?.replaceChildren()
    } }
}
