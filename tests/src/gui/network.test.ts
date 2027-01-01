/* Exercise real adapter routing and failure boundaries without changing the host network. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { network_status, network_action } from "../../../src/gui/io/system.ts"
import { parse_desktop_request } from "../../../shared/host/desktop.ts"
import type { Command } from "../../../src/gui/wm/command.ts"

function supplicant(fail = ""): { run: Command, calls: [string, string[]][] } {
    const calls: [string, string[]][] = []
    return { calls, run: async (file, args) => {
        calls.push([file, args])
        if (file === "nmcli") throw new Error("spawn nmcli ENOENT")
        if (file === "ip") return args.includes("address") ? JSON.stringify([{ ifname: "lo" }, { ifname: "wlan0", operstate: "UP", addr_info: [{ local: "192.0.2.4", prefixlen: 24 }] }, { ifname: "eth0", operstate: "DOWN" }]) : ""
        if (file === "iw") return "phy#0\n\tInterface wlan0\n"
        if (file === "rfkill") throw new Error("spawn rfkill ENOENT")
        if (file === "dhcpcd") return ""
        assert.equal(file, "wpa_cli")
        if (args.includes(fail)) return "FAIL\n"
        if (args[0] === "interface") return "Available interfaces:\nwlan0\n"
        if (args.includes("status")) return "wpa_state=COMPLETED\nssid=Cafe\n"
        if (args.includes("list_networks")) return "network id / ssid / bssid / flags\n0\tCafe\tany\t[CURRENT]\n"
        if (args.includes("scan_results")) return "bssid / frequency / signal level / flags / ssid\n02:00:00:00:00:01\t2412\t-55\t[WPA2-PSK-CCMP][ESS]\tCafe\n02:00:00:00:00:02\t2412\t-70\t[ESS]\tOpen\n"
        return args.includes("add_network") ? "1\n" : "OK\n"
    } }
}

test("wpa_supplicant and ip expose links, saved profiles and access points without nmcli", async () => {
    const { run } = supplicant(), state = await network_status(run)
    assert.equal(state.backend, "wpa_supplicant"); assert.equal(state.device, "wlan0")
    assert.equal(state.devices.length, 2)
    assert.deepEqual(state.saved, [{ id: "wpa:wlan0:0", name: "Cafe", type: "wireless" }])
    assert.deepEqual(state.access_points[0], { ssid: "Cafe", signal: 90, secure: true, active: true, authentication: "psk" })
})

test("saved and new supplicant networks use validated argument vectors and DHCP", async () => {
    const { run, calls } = supplicant()
    await network_action(run, { op: "network_up", id: "wpa:wlan0:0" })
    assert(calls.some(([file, args]) => file === "wpa_cli" && args.join(" ") === "-i wlan0 select_network 0"))
    await network_action(run, { op: "network_join", ssid: "Cafe", password: "quoted$pass", device: "wlan0" })
    const psk = calls.find(([, args]) => args.includes("psk"))![1].at(-1)!
    assert.match(psk, /^[a-f0-9]{64}$/)
    assert(!calls.some(([, args]) => args.includes("quoted$pass")))
    assert(calls.some(([file, args]) => file === "dhcpcd" && args.join(" ") === "-n wlan0"))
})

test("supplicant FAIL replies reject and remove only the incomplete new profile", async () => {
    const { run, calls } = supplicant("set_network")
    await assert.rejects(network_action(run, { op: "network_join", ssid: "Cafe", password: "password" }), /rejected set_network/)
    assert(calls.some(([, args]) => args.join(" ") === "-i wlan0 remove_network 1"))
    assert(!calls.some(([file]) => file === "dhcpcd"))
})

test("radio control uses ip when optional rfkill is absent", async () => {
    const { run, calls } = supplicant()
    await network_action(run, { op: "network_wifi", enabled: true })
    assert(calls.some(([file, args]) => file === "ip" && args.join(" ") === "link set dev wlan0 up"))
    assert(calls.some(([, args]) => args.join(" ") === "-i wlan0 reassociate"))
})

test("ip-only hosts show their addresses without exposing unavailable Wi-Fi controls", async () => {
    const state = await network_status(async (file) => {
        if (file === "ip") return JSON.stringify([{ ifname: "eth0", operstate: "UP", addr_info: [{ local: "192.0.2.8", prefixlen: 24 }] }])
        throw new Error(`spawn ${file} ENOENT`)
    })
    assert.equal(state.backend, "ip"); assert.equal(state.wifi_available, false)
    assert.equal(state.devices[0].connection, "192.0.2.8/24")
    await assert.rejects(network_status(async () => { throw new Error("Permission denied") }), /Permission denied/)
})

test("NetworkManager profiles stay with their manager and stale IDs cannot change networks", async () => {
    const uuid = "12345678-1234-4234-8234-123456789abc", calls: string[][] = []
    const run: Command = async (_file, args) => {
        calls.push(args)
        if (args.join(" ") === "radio wifi") return "enabled\n"
        if (args.includes("DEVICE,TYPE,STATE,CONNECTION")) return "eth0:ethernet:connected:Wired\n"
        if (args.includes("NAME,UUID,TYPE")) return `Wired:${uuid}:802-3-ethernet\n`
        return ""
    }
    await network_action(run, { op: "network_up", id: `nm:${uuid}` })
    assert(calls.some(args => args.join(" ") === `--wait 12 connection up uuid ${uuid}`))
    await assert.rejects(network_action(run, { op: "network_up", id: "wpa:wlan0:0" }), /no longer available/)
    for (const request of [{ op: "network_up", id: "wpa:--help:0" }, { op: "network_join", ssid: "Cafe", device: "wlan0;reboot" }, { op: "network_up", id: "wpa:wlan0:0;reboot" }]) assert.throws(() => parse_desktop_request(request))
})
