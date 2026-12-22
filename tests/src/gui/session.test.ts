/* Session-mode detection and the parsers behind the tray. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { detect_session } from "../../../src/gui/session.ts"
import { bare_children } from "../../../src/gui/wm/bare.ts"
import { terse, parse_sound } from "../../../src/gui/io/system.ts"
import { parse_desktop_request } from "../../../shared/host/desktop.ts"
import { exec_args, desktop_entry } from "../../../src/gui/io/apps.ts"
import { cell } from "../../../src/gui/input/cell.ts"
import { parse_drives, detachable } from "../../../src/gui/io/devices.ts"

test("session mode needs an X display with no window manager", async () => {
    const env = { DISPLAY: ":0" }
    assert.equal(await detect_session(env, async () => "_NET_SUPPORTING_WM_CHECK:  no such atom on any window.", "linux"), true)
    assert.equal(await detect_session(env, async () => "_NET_SUPPORTING_WM_CHECK(WINDOW): window id # 0x200001", "linux"), false)
    assert.equal(await detect_session({}, async () => "", "linux"), false)
})

test("bare X, nmcli and wpctl output parse", () => {
    const tree = '     0x1400003 "me@host: ~": ("xterm" "XTerm")  484x316+0+0  +0+0\n     0x600001 (has no name): ()  10x10+10+10  +10+10'
    assert.deepEqual(bare_children(tree), [{ id: "0x1400003", title: "me@host: ~", app: "XTerm", width: 484, height: 316, x: 0, y: 0 }])
    assert.deepEqual(terse("*:70:WPA2:Cafe\\: 5G"), ["*", "70", "WPA2", "Cafe: 5G"])
    const sound = parse_sound("Audio\n ├─ Sinks:\n │  *   46. Speakers        [vol: 0.40]\n │  \n ├─ Sources:\n │      47. Mic [vol: 1.00 MUTED]\nVideo\n ├─ Sources:\n │  *   50. Camera\n")
    assert.deepEqual(sound, { outputs: [{ id: 46, name: "Speakers", active: true, level: .4, muted: false }], inputs: [{ id: 47, name: "Mic", active: false, level: 1, muted: true }] })
    assert.throws(() => parse_desktop_request({ op: "network_join", ssid: "--help" }))
})

test("application entries and drives are read without trusting their text", () => {
    assert.deepEqual(exec_args('"/opt/My App/run" --name "a \\"b\\"" %U 100%%'), ["/opt/My App/run", "--name", 'a "b"', "100%"])
    assert.equal(desktop_entry("[Desktop Entry]\nName=Editor\n[Desktop Action new]\nName=New").Name, "Editor")
    const [root, stick] = parse_drives(JSON.stringify({ blockdevices: [{ path: "/dev/sda1", fstype: "ext4", size: "9G", mountpoint: "/", hotplug: false }, { path: "/dev/sdb", tran: "usb", children: [{ path: "/dev/sdb1", fstype: "vfat", size: "1G", mountpoint: "/media/usb" }] }] }))
    assert.equal(detachable(root), false)
    assert.equal(detachable(stick), true)
    assert.throws(() => parse_desktop_request({ op: "drive", action: "eject", path: "/etc/passwd" }))
    assert.throws(() => parse_desktop_request({ op: "launch", id: "../x" }))
})

test("numpad grid cells follow the keypad", () => {
    const area = { x: 0, y: 0, width: 900, height: 600 }
    assert.deepEqual(cell(area, 7), { x: 0, y: 0, width: 300, height: 200 })
    assert.deepEqual(cell(area, 3), { x: 600, y: 400, width: 300, height: 200 })
    assert.deepEqual(cell(area, 5), { x: 300, y: 200, width: 300, height: 200 })
})
