/* Tray adapters select the active network controller; system tools receive arguments, never shell text. */
import { pbkdf2Sync } from "node:crypto"
import type { Desktop_Request, Native_Network, Native_Sound, Native_Sound_Device } from "../../../shared/host/desktop.ts"
import type { Command } from "../wm/command.ts"

/** nmcli -t escapes ':' and '\' inside values. */
export function terse(line: string): string[] {
    const fields = [""]
    for (let i = 0; i < line.length; i++) {
        if (line[i] === "\\" && i + 1 < line.length) fields[fields.length - 1] += line[++i]
        else if (line[i] === ":") fields.push("")
        else fields[fields.length - 1] += line[i]
    }
    return fields
}
const rows = (text: string) => text.split("\n").filter(Boolean).map(terse)

async function managed_network(run: Command): Promise<Native_Network> {
    const wifi = (await run("nmcli", ["radio", "wifi"])).trim() === "enabled"
    const devices = rows(await run("nmcli", ["-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"]))
        .filter(row => row[1] !== "loopback" && row[1] !== "wifi-p2p").map(([device, type, state, connection]) => ({ device, type, state, connection }))
    const saved = rows(await run("nmcli", ["-t", "-f", "NAME,UUID,TYPE", "connection", "show"]))
        .filter(row => row[2] !== "loopback").map(([name, uuid, type]) => ({ name, id: `nm:${uuid}`, type }))
    const found = new Map<string, Native_Network["access_points"][number]>()
    if (wifi && devices.some(item => item.type === "wifi")) for (const [used, signal, security, ssid] of rows(await run("nmcli", ["-t", "-f", "IN-USE,SIGNAL,SECURITY,SSID", "device", "wifi", "list"]))) {
        const item = { ssid, signal: Number(signal) || 0, secure: !!security && security !== "--", active: used === "*" }, old = found.get(ssid)
        if (ssid && (!old || item.active || !old.active && item.signal > old.signal)) found.set(ssid, item)
    }
    return { backend: "networkmanager", wifi, wifi_available: devices.some(item => item.type === "wifi"), devices, saved, access_points: [...found.values()].sort((a, b) => Number(b.active) - Number(a.active) || b.signal - a.signal).slice(0, 40) }
}

// Missing tools/controllers permit another backend. Permission and malformed-data
// failures still surface, rather than silently looking like a disconnected link.
function absent(error: unknown): boolean {
    return /ENOENT|not running|Failed to connect to (?:non-global ctrl_ifname|wpa_supplicant)|Could not connect to wpa_supplicant|Connection refused/i.test(String(error))
}
async function optional(run: Command, file: string, args: string[]): Promise<string | null> {
    try { return await run(file, args) } catch (error) { if (absent(error)) return null; throw error }
}
const wifi_name = (value: string) => value.replace(/(?:\\x[\da-f]{2})+/gi, bytes => Buffer.from([...bytes.matchAll(/\\x([\da-f]{2})/gi)].map(match => parseInt(match[1], 16))).toString("utf8")).replaceAll("\\\\", "\\")

export async function network_status(run: Command): Promise<Native_Network> {
    try { return await managed_network(run) } catch (error) { if (!absent(error)) throw error }
    const links = JSON.parse(await run("ip", ["-j", "address", "show"])) as { ifname: string, operstate?: string, flags?: string[], addr_info?: { local: string, prefixlen: number }[] }[]
    if (!Array.isArray(links)) throw new Error("ip returned an invalid interface list")
    const wireless = await optional(run, "iw", ["dev"]), interfaces = await optional(run, "wpa_cli", ["interface"])
    const names = new Set([...(wireless?.matchAll(/^\s*Interface ([A-Za-z0-9_.-]{1,15})\s*$/gm) ?? [])].map(match => match[1]))
    for (const line of (interfaces ?? "").split("\n")) if (links.some(link => link.ifname === line.trim())) names.add(line.trim())
    const device = [...names].find(name => links.some(link => link.ifname === name))
    const status = device ? await optional(run, "wpa_cli", ["-i", device, "status"]) : null
    const connected = /^ssid=(.*)$/m.exec(status ?? "")?.[1] ?? ""
    const controlled = !!status?.includes("wpa_state=")
    const state: Native_Network = {
        backend: controlled ? "wpa_supplicant" : "ip", wifi: controlled && !status!.includes("wpa_state=INTERFACE_DISABLED"), wifi_available: controlled, device,
        devices: links.filter(link => link.ifname !== "lo").map(link => ({ device: link.ifname, type: names.has(link.ifname) ? "wifi" : "ethernet", state: link.operstate ?? "UNKNOWN", connection: link.ifname === device && connected ? wifi_name(connected) : (link.addr_info ?? []).map(address => `${address.local}/${address.prefixlen}`).join(", ") })),
        saved: [], access_points: [],
    }
    if (!controlled) return state
    const saved = await run("wpa_cli", ["-i", device!, "list_networks"])
    state.saved = saved.split("\n").flatMap(line => {
        const [id, name] = line.split("\t")
        return /^\d+$/.test(id) && name ? [{ id: `wpa:${device}:${id}`, name: wifi_name(name), type: "wireless" }] : []
    })
    if (state.wifi) {
        const points = await run("wpa_cli", ["-i", device!, "scan_results"]), found = new Map<string, Native_Network["access_points"][number]>()
        for (const line of points.split("\n")) {
            const [bssid, _frequency, strength, flags, name] = line.split("\t")
            if (!/^(?:[\da-f]{2}:){5}[\da-f]{2}$/i.test(bssid) || !name) continue
            const ssid = wifi_name(name), secure = /WPA|RSN|WEP|SAE|EAP/.test(flags)
            const point = { ssid, signal: Math.max(0, Math.min(100, 2 * (Number(strength) + 100))), secure, active: ssid === wifi_name(connected), authentication: !secure ? "open" as const : /PSK/.test(flags) ? "psk" as const : "unsupported" as const }
            const old = found.get(ssid)
            if (!old || point.active || !old.active && point.signal > old.signal) found.set(ssid, point)
        }
        state.access_points = [...found.values()].sort((a, b) => Number(b.active) - Number(a.active) || b.signal - a.signal).slice(0, 40)
    }
    return state
}

async function wpa_command(run: Command, device: string, args: string[]): Promise<string> {
    const value = (await run("wpa_cli", ["-i", device, ...args])).trim()
    if (/^(?:FAIL|UNKNOWN COMMAND)(?:\b|-)/m.test(value)) throw new Error(`wpa_supplicant rejected ${args[0]}`)
    return value
}
async function network_address(run: Command, device: string): Promise<void> {
    if (await optional(run, "dhcpcd", ["-n", device]) !== null) return
    if (await optional(run, "dhclient", ["-1", device]) !== null) return
    if (await optional(run, "udhcpc", ["-i", device, "-q", "-n"]) !== null) return
    throw new Error("Wi-Fi selected, but DHCP needs dhcpcd, dhclient or udhcpc")
}
export async function network_action(run: Command, request: Extract<Desktop_Request, { op: "network_wifi" | "network_up" | "network_join" }>): Promise<void> {
    const state = await network_status(run)
    if (state.backend === "networkmanager") {
        if (request.op === "network_wifi") await run("nmcli", ["radio", "wifi", request.enabled ? "on" : "off"])
        else if (request.op === "network_up") {
            if (!state.saved.some(item => item.id === request.id)) throw new Error("The network profile is no longer available")
            await run("nmcli", ["--wait", "12", "connection", "up", "uuid", request.id.slice(3)], 13000)
        } else await run("nmcli", ["--wait", "12", "device", "wifi", "connect", request.ssid, ...(request.password ? ["password", request.password] : [])], 13000)
        return
    }
    const device = state.device
    if (state.backend !== "wpa_supplicant" || !device) throw new Error("Wi-Fi control requires a running wpa_supplicant or NetworkManager")
    if (request.op === "network_wifi") {
        await optional(run, "rfkill", [request.enabled ? "unblock" : "block", "wlan"])
        await run("ip", ["link", "set", "dev", device, request.enabled ? "up" : "down"])
        if (request.enabled) await wpa_command(run, device, ["reassociate"])
    } else if (request.op === "network_up") {
        const saved = state.saved.find(item => item.id === request.id)
        if (!saved) throw new Error("The network profile is no longer available")
        await wpa_command(run, device, ["select_network", saved.id.split(":").at(-1)!])
        await network_address(run, device)
    } else {
        if (request.device && request.device !== device) throw new Error("The wireless interface has changed")
        const point = state.access_points.find(item => item.ssid === request.ssid)
        if (!point || point.authentication === "unsupported") throw new Error("Select an available open or WPA-PSK network; enterprise/WPA3-only networks need an existing supplicant profile")
        if (point.secure && !request.password) throw new Error("This network requires a password")
        const id = await wpa_command(run, device, ["add_network"])
        if (!/^\d+$/.test(id)) throw new Error("wpa_supplicant did not create a network")
        let selected = false
        try {
            await wpa_command(run, device, ["set_network", id, "ssid", Buffer.from(request.ssid).toString("hex")])
            await wpa_command(run, device, ["set_network", id, "key_mgmt", point.secure ? "WPA-PSK" : "NONE"])
            if (point.secure) await wpa_command(run, device, ["set_network", id, "psk", pbkdf2Sync(request.password!, request.ssid, 4096, 32, "sha1").toString("hex")])
            await wpa_command(run, device, ["select_network", id]); selected = true
            await network_address(run, device)
        } catch (error) {
            if (!selected) {
                try { await wpa_command(run, device, ["remove_network", id]) }
                catch (cleanup) { throw new AggregateError([error, cleanup], "Wi-Fi setup failed and its incomplete profile could not be removed") }
            }
            throw error
        }
    }
}

export function parse_sound(status: string): Native_Sound {
    const sound: Native_Sound = { outputs: [], inputs: [] }
    let audio = false, list: Native_Sound_Device[] | null = null
    for (const line of status.split("\n")) {
        if (/^\S/.test(line)) { audio = line.trim() === "Audio"; list = null; continue }
        const heading = /(Devices|Sinks|Sources|Filters|Streams|Sink endpoints|Source endpoints):\s*$/.exec(line)
        if (heading) { list = heading[1] === "Sinks" ? sound.outputs : heading[1] === "Sources" ? sound.inputs : null; continue }
        const match = audio && list ? /(\*)?\s*(\d+)\.\s+(.*?)\s*(?:\[vol:\s*(\d+(?:\.\d+)?)(\s+MUTED)?\])?\s*$/.exec(line) : null
        if (match) list!.push({ id: Number(match[2]), name: match[3], active: !!match[1], level: Math.min(1, Number(match[4] ?? 0)), muted: !!match[5] })
    }
    return sound
}
export const sound_status = async (run: Command) => parse_sound(await run("wpctl", ["status"]))
