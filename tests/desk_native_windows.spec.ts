import { test, expect, type Page } from "./desk_fixture.ts"
test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { value: navigator.userAgent + " Electron/45.8.2" }))
})
async function native_bridge(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const native = [{ id: "21", title: "Native editor", app: "Editor", x: 0, y: 0, width: 400, height: 300 }]
        ;(window as any).nativeCalls = []
        window.addEventListener("message", event => {
            if (event.source !== window || event.data?.channel !== "jazu-host" || event.data.direction !== "to_host" || event.data.message?.type !== "desktop") return
            const { id, request } = event.data.message
            ;(window as any).nativeCalls.push(request)
            let result: unknown = {}
            if (request.op === "environment") result = { session: false }
            if (request.op === "info") result = { platform: "linux", home: "/", root: "/", user: "tester", wm: "i3", audio: false, input: false }
            if (request.op === "windows") result = native.slice()
            if (request.op === "window_close") native.splice(native.findIndex(item => item.id === request.id), 1)
            if (request.op === "fs") result = request.request.op === "list" ? { op: "list", entries: [] } : { op: "stat", stat: { kind: "directory", size: 0, mtime: 0 } }
            window.postMessage({ channel: "jazu-host", direction: "to_page", message: { type: "desktop_result", id, result } }, location.origin)
        })
    })
}
test("native applications join desk layouts, resize, hide, return and close through the native bridge", async ({ page }) => {
    await native_bridge(page)
    await page.goto("/desk")
    await page.evaluate(() => window.postMessage({ channel: "jazu-host", direction: "to_page", message: { type: "hello", extension: "electron" } }, location.origin))
    const slot = page.locator('[data-native-slot="21"]')
    await expect(slot).toBeVisible()
    await expect.poll(() => page.evaluate(() => (window as any).nativeCalls.filter((r: any) => r.op === "project").length)).toBeGreaterThan(0)
    const original = await slot.boundingBox()
    await page.setViewportSize({ width: 1600, height: 900 })
    await expect.poll(() => page.evaluate(() => (window as any).nativeCalls.filter((r: any) => r.op === "project").length)).toBeGreaterThan(1)
    expect(await slot.boundingBox()).not.toEqual(original)
    // The ordinary Windows menu hides and restores the same native slot.
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:windows"] > summary').click()
    const entry = page.locator('.desk_window_entry[data-window-id="2"]')
    const parent = page.locator('.desk_window_entry[data-window-id="1"]')
    await entry.locator(":scope > details > summary").dragTo(parent.locator(":scope > details > summary"))
    await expect(parent.locator('[data-window-id="2"]')).toHaveCount(1)
    await parent.locator(":scope > details > summary").dragTo(entry.locator(":scope > details > summary"))
    await expect(entry.locator('[data-window-id="1"]')).toHaveCount(0)
    await entry.locator(":scope > details > summary").click()
    const options = page.locator('[data-options-for="desk:windows"]')
    await options.getByRole("button", { name: "Hide window", exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as any).nativeCalls.some((r: any) => r.op === "window_visible" && !r.visible))).toBe(true)
    await options.getByRole("button", { name: "Show window", exact: true }).click()
    await expect(slot).toBeVisible()
    await expect.poll(() => page.evaluate(() => (window as any).nativeCalls.some((r: any) => r.op === "window_visible" && r.visible))).toBe(true)
    const focused = await page.evaluate(() => (window as any).nativeCalls.filter((r: any) => r.op === "focus").length)
    await options.getByRole("button", { name: "Show window", exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as any).nativeCalls.filter((r: any) => r.op === "focus").length)).toBeGreaterThan(focused)
    await options.getByRole("button", { name: "Delete", exact: true }).click()
    await expect(slot).toHaveCount(0)
    expect(await page.evaluate(() => (window as any).nativeCalls.filter((r: any) => r.op === "window_close").length)).toBe(1)
})

test("a fixed desk preserves its authored windows when the native bridge becomes available", async ({ page }) => {
    await native_bridge(page)
    await page.route(/\/desk\/?$/, async route => {
        const response = await route.fetch()
        await route.fulfill({ response, body: (await response.text()).replace('id="desk"', 'id="desk" data-fixed=""') })
    })
    await page.goto("/desk")
    await page.evaluate(() => window.postMessage({ channel: "jazu-host", direction: "to_page", message: { type: "hello", extension: "electron" } }, location.origin))
    await expect.poll(() => page.evaluate(() => (window as any).nativeCalls.some((r: any) => r.op === "info"))).toBe(true)
    await expect(page.locator("[data-native-desktop]")).toHaveCount(0)
    await expect(page.locator(".desk_wbox")).toHaveCount(1)
    await expect(page.locator("[data-native-slot]")).toHaveCount(0)
    expect(await page.evaluate(() => (window as any).nativeCalls.some((r: any) => ["project", "window_visible", "window_close"].includes(r.op)))).toBe(false)
})

test("portrait navigation overlays temporarily hide native surfaces", async ({ page }) => {
    await native_bridge(page)
    await page.setViewportSize({ width: 600, height: 900 })
    await page.goto("/desk")
    await page.evaluate(() => window.postMessage({ channel: "jazu-host", direction: "to_page", message: { type: "hello", extension: "electron" } }, location.origin))
    await expect(page.locator('[data-native-slot="21"]')).toBeVisible()
    await page.locator("#head_menu > summary").click()
    await expect.poll(() => page.evaluate(() => (window as any).nativeCalls.some((r: any) => r.op === "window_visible" && !r.visible))).toBe(true)
    await page.locator("#head_menu > summary").click()
    await expect.poll(() => page.evaluate(() => (window as any).nativeCalls.some((r: any) => r.op === "window_visible" && r.visible))).toBe(true)
})

test("session tray groups collapse, show icons and retain readable network and volume headers", async ({ page }) => {
    await page.addInitScript(() => {
        window.addEventListener("message", event => {
            if (event.source !== window || event.data?.channel !== "jazu-host" || event.data.direction !== "to_host" || event.data.message?.type !== "desktop") return
            const { id, request } = event.data.message
            const result = request.op === "environment" ? { session: true }
                : request.op === "info" ? { platform: "linux", home: "/", root: "/", user: "tester", wm: "bare", session: true, audio: true, input: true }
                : request.op === "battery" ? null : request.op === "session_state" ? { notices: [], icons: [] }
                : request.op === "windows" ? []
                : request.op === "apps" ? [{ id: "firefox", name: "Firefox", group: "Internet" }, { id: "htop", name: "htop", group: "System" }]
                : request.op === "devices" ? { bluetooth: { powered: true, devices: [{ address: "00:11:22:33:44:55", name: "Keyboard", connected: true }] }, drives: [{ path: "/dev/sda1", name: "Main disk", size: "16G", mount: "/", removable: false }], usb: ["USB keyboard"] }
                : request.op === "network" ? { backend: "ip", wifi: false, wifi_available: false, devices: [{ device: "eth0", type: "ethernet", state: "UP", connection: "192.0.2.8/24" }], access_points: [], saved: [] }
                : request.op === "sound" ? { inputs: [], outputs: [] }
                : request.op === "fs" ? request.request.op === "list" ? { op: "list", entries: [] } : { op: "stat", stat: { kind: "directory", size: 0, mtime: 0 } } : {}
            window.postMessage({ channel: "jazu-host", direction: "to_page", message: { type: "desktop_result", id, result } }, location.origin)
        })
    })
    await page.goto("/desk")
    await page.evaluate(() => window.postMessage({ channel: "jazu-host", direction: "to_page", message: { type: "hello", extension: "electron" } }, location.origin))
    const network = page.locator("#head_tray_network > summary")
    await expect(network).toBeVisible(); await expect(network).toHaveAttribute("title", "Network")
    await network.click(); await expect(page.locator("#head_tray_network")).toContainText("192.0.2.8/24")
    await page.locator("#head_tray_devices > summary").click()
    const devices = page.locator("#head_tray_devices")
    for (const label of ["Bluetooth", "Disks", "USB"]) {
        const summary = devices.getByText(label, { exact: true }).locator("..")
        await expect(summary).toBeVisible()
        expect(await summary.locator(".desk_tray_group_icon").evaluate(node => !!node.textContent?.trim() || !!node.querySelector("svg path[d]"))).toBe(true)
        await expect(summary.locator("..")).not.toHaveAttribute("open", "")
        await summary.click()
        await expect(summary.locator("..")).toHaveAttribute("open", "")
    }
    await expect(devices.getByRole("button", { name: "✓ Keyboard" })).toBeVisible()
    await expect(devices.getByText("USB keyboard", { exact: true })).toBeVisible()
    const outlined = await devices.locator(".desk_tray_group > ul > li").first().evaluate(node => getComputedStyle(node).borderTopWidth)
    expect(parseFloat(outlined)).toBeGreaterThan(0)
    await page.locator("#head_tray_apps > summary").click()
    const internet = page.locator("#head_tray_apps").getByText("Internet", { exact: true }).locator("..")
    await expect(internet.locator(".desk_tray_group_icon")).not.toBeEmpty()
    await expect(page.getByRole("button", { name: "Firefox", exact: true })).toBeHidden()
    await internet.click(); await expect(page.getByRole("button", { name: "Firefox", exact: true })).toBeVisible()
    await page.screenshot({ path: ".cache/desktop-session-tray.png" })
    const sizes = await page.evaluate(() => ["apps", "network", "devices", "sound"].map(name => {
        const rect = document.querySelector(`#head_tray_${name} > summary .tray_glyph`)!.getBoundingClientRect()
        return [rect.width, rect.height]
    }))
    expect(sizes.every(size => size[0] === sizes[0][0] && size[1] === sizes[0][1])).toBe(true)
})

test("a host terminal starts even when the browser WASM shell is not ready", async ({ page }) => {
    await page.addInitScript(() => {
        const runtime = { programs: {}, ready: new Promise<void>(() => {}) }
        Object.defineProperty(window, "jazu_desk_shell", { configurable: true, get: () => runtime, set: () => {} })
        window.addEventListener("message", event => {
            if (event.source !== window || event.data?.channel !== "jazu-host" || event.data.direction !== "to_host") return
            const message = event.data.message
            const reply = (value: unknown) => window.postMessage({ channel: "jazu-host", direction: "to_page", message: value }, location.origin)
            if (message.type === "hello") reply({ type: "host_ready", user: "tester", hostname: "fixture", home: "/", shell: "/bin/sh", pty: "python" })
            else if (message.type === "open") { reply({ type: "opened", id: message.id }); reply({ type: "output", id: message.id, data: btoa("HOST_SHELL_READY\r\n$ ") }) }
            else if (message.type === "desktop") {
                const result = message.request.op === "info" ? { platform: "linux", home: "/", root: "/", user: "tester", wm: null, audio: false, input: false }
                    : message.request.op === "battery" ? null
                    : message.request.op === "fs" ? { op: "list", entries: [] } : {}
                reply({ type: "desktop_result", id: message.id, result })
            }
        })
    })
    await page.goto("/desk")
    await page.evaluate(() => window.postMessage({ channel: "jazu-host", direction: "to_page", message: { type: "hello", extension: "electron" } }, location.origin))
    await expect(page.locator(".desk")).toHaveAttribute("data-compute", "host-computer")
    await page.keyboard.press("Control+Enter")
    const pane = page.locator(".desk_wbox").last()
    await pane.getByRole("button", { name: "Open terminal", exact: true }).click()
    await expect(pane.locator(".xterm-rows")).toContainText("HOST_SHELL_READY")
    await expect(pane.locator(".desk_wbox_head_path")).toHaveValue(/^pid:/)
    await expect(page.locator(".head_tab_name").filter({ hasText: "Host terminal" })).toBeVisible()
})
