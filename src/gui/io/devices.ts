/* Battery, power, Bluetooth, USB and drives through sysfs, systemd, BlueZ and UDisks. */
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import type { Native_Battery, Native_Devices, Native_Drive, Desktop_Request } from "../../../shared/host/desktop.ts"
import type { Command } from "../wm/command.ts"

export async function battery_status(root = "/sys/class/power_supply"): Promise<Native_Battery | null> {
    for (const name of await readdir(root).catch(() => [] as string[])) {
        const read = (file: string) => readFile(join(root, name, file), "utf8").then(value => value.trim(), () => "")
        // "Device" scope is a mouse or headset battery, not this computer's.
        if (await read("type") !== "Battery" || await read("scope") === "Device") continue
        const unit = await read("energy_now") ? "energy" : "charge", state = await read("status")
        const now = Number(await read(`${unit}_now`)), full = Number(await read(`${unit}_full`)), rate = Math.abs(Number(await read(unit === "energy" ? "power_now" : "current_now")))
        const left = state === "Charging" ? full - now : state === "Discharging" ? now : 0
        return { percent: Math.min(100, Number(await read("capacity")) || 0), state, ...(rate > 0 && left > 0 ? { minutes: Math.round(left / rate * 60) } : {}) }
    }
    return null
}
export async function power(run: Command, action: "shutdown" | "reboot"): Promise<void> {
    const verb = action === "shutdown" ? "poweroff" : "reboot"
    // Systems without systemd provide the plain command.
    await run("systemctl", [verb]).catch(() => run(verb, []))
}

export function parse_drives(source: string): Native_Drive[] {
    const drives: Native_Drive[] = []
    const walk = (node: any, removable: boolean) => {
        removable ||= node.hotplug === true || node.rm === true || node.tran === "usb"
        if (node.fstype && node.fstype !== "swap") drives.push({ path: node.path, name: node.label || node.model || node.path, size: node.size, mount: node.mountpoint || "", removable })
        for (const child of node.children ?? []) walk(child, removable)
    }
    for (const node of JSON.parse(source).blockdevices) walk(node, false)
    return drives
}
const drives = async (run: Command) => parse_drives(await run("lsblk", ["-J", "-o", "PATH,LABEL,MODEL,SIZE,FSTYPE,MOUNTPOINT,HOTPLUG,RM,TRAN"]))
/** System mounts are never offered for unmounting. */
export const detachable = (drive: Native_Drive) => /^\/(media|run\/media|mnt)\//.test(drive.mount) || drive.removable && !/^\/($|boot|home|usr|var)/.test(drive.mount)

export async function devices_status(run: Command): Promise<Native_Devices> {
    const bluetooth = await (async () => {
        const powered = /Powered: yes/.test(await run("bluetoothctl", ["show"]))
        const known = [...(await run("bluetoothctl", ["devices"])).matchAll(/^Device ([\dA-F:]{17}) (.*)$/gim)].slice(0, 16)
        return { powered, devices: await Promise.all(known.map(async ([, address, name]) => ({ address, name, connected: /Connected: yes/.test(await run("bluetoothctl", ["info", address]).catch(() => "")) }))) }
    })().catch(() => null)
    const usb = await run("lsusb", []).then(text => text.split("\n").flatMap(line => { const name = /ID [\da-f:]{9} (.+)$/i.exec(line)?.[1]; return name && !/root hub/i.test(name) ? [name] : [] }), () => [])
    return { bluetooth, usb, drives: (await drives(run).catch(() => [])).map(item => ({ ...item, detachable: detachable(item) })) }
}
export async function bluetooth(run: Command, request: Extract<Desktop_Request, { op: "bluetooth" }>): Promise<void> {
    if (request.action === "power_on" || request.action === "power_off") await run("bluetoothctl", ["power", request.action === "power_on" ? "on" : "off"])
    else if (request.action === "scan") await run("bluetoothctl", ["--timeout", "8", "scan", "on"], 10000)
    else if (request.address) {
        if (request.action === "connect") for (const step of ["pair", "trust"]) await run("bluetoothctl", [step, request.address], 8000).catch(() => {})
        await run("bluetoothctl", [request.action, request.address], 10000)
    }
}
export async function drive(run: Command, action: "mount" | "unmount" | "eject", path: string): Promise<void> {
    const list = await drives(run), target = list.find(item => item.path === path)
    if (!target || action !== "mount" && !(target.mount ? detachable(target) : target.removable)) throw new Error("That drive cannot be changed")
    if (action === "mount") await run("udisksctl", ["mount", "-b", path], 12000)
    else {
        if (target.mount) await run("udisksctl", ["unmount", "-b", path], 12000)
        if (action === "eject") await run("udisksctl", ["power-off", "-b", path], 12000)
    }
}
