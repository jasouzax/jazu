/* Tray adapters: NetworkManager (nmcli) and PipeWire (wpctl). Arguments only, never shell text. */
import type { Native_Network, Native_Sound, Native_Sound_Device } from "../../../shared/host/desktop.ts"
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

export async function network_status(run: Command): Promise<Native_Network> {
    const wifi = (await run("nmcli", ["radio", "wifi"])).trim() === "enabled"
    const devices = rows(await run("nmcli", ["-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"]))
        .filter(row => row[1] !== "loopback" && row[1] !== "wifi-p2p").map(([device, type, state, connection]) => ({ device, type, state, connection }))
    const saved = rows(await run("nmcli", ["-t", "-f", "NAME,UUID,TYPE", "connection", "show"]))
        .filter(row => row[2] !== "loopback").map(([name, uuid, type]) => ({ name, uuid, type }))
    const found = new Map<string, Native_Network["access_points"][number]>()
    if (wifi && devices.some(item => item.type === "wifi")) for (const [used, signal, security, ssid] of rows(await run("nmcli", ["-t", "-f", "IN-USE,SIGNAL,SECURITY,SSID", "device", "wifi", "list"]))) {
        const item = { ssid, signal: Number(signal) || 0, secure: !!security && security !== "--", active: used === "*" }, old = found.get(ssid)
        if (ssid && (!old || item.active || !old.active && item.signal > old.signal)) found.set(ssid, item)
    }
    return { wifi, devices, saved, access_points: [...found.values()].sort((a, b) => Number(b.active) - Number(a.active) || b.signal - a.signal).slice(0, 40) }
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
