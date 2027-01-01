/* Native launch policy covers the desktop and Browser services, before optional Xvfb wrapping. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { electron_command } from "../../../src/cli/electron.ts"

test("Linux root Electron launches include the required switch before the application entry", () => {
    const args = ["main.ts", "--kiosk"]
    assert.deepEqual(electron_command("electron", args, { DISPLAY: ":0" }, "linux", 0), {
        executable: "electron", args: ["--no-sandbox", "main.ts", "--kiosk"],
    })
    assert.deepEqual(args, ["main.ts", "--kiosk"])
    assert.deepEqual(electron_command("electron", ["--no-sandbox", "main.ts"], {}, "linux", 0).args, ["--no-sandbox", "main.ts"])
})

test("ordinary users and other platforms retain Electron's sandbox defaults", () => {
    for (const [platform, uid] of [["linux", 1000], ["win32", 0], ["darwin", 0]] as const) {
        assert.deepEqual(electron_command("electron", ["main.ts"], {}, platform, uid), { executable: "electron", args: ["main.ts"] })
    }
})

test("Xvfb wraps only requested Linux displays and preserves the root Electron arguments", () => {
    assert.deepEqual(electron_command("electron", ["main.ts"], { JAZU_VIRTUAL_DISPLAY: "1" }, "linux", 0), {
        executable: "xvfb-run", args: ["-a", "-s", "-screen 0 1440x1000x24", "electron", "--no-sandbox", "main.ts"],
    })
    for (const env of [{ DISPLAY: ":0" }, { WAYLAND_DISPLAY: "wayland-0" }]) {
        assert.equal(electron_command("electron", ["main.ts"], { ...env, JAZU_VIRTUAL_DISPLAY: "1" }, "linux", 1000).executable, "electron")
    }
    assert.equal(electron_command("electron", ["main.ts"], { JAZU_VIRTUAL_DISPLAY: "1" }, "win32", 0).executable, "electron")
})
