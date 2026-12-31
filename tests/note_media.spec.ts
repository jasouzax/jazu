/* Actual reader, Canvas/WebCodecs, audio muxing and cancellation checks. */
import { readFile } from "node:fs/promises"
import { test, expect } from "./desk_fixture.ts"
import { Input, BufferSource, ALL_FORMATS, EncodedPacketSink } from "mediabunny"

test("chaos note opens its shared Overview and runs the Python child window", async ({ page }) => {
    test.setTimeout(150000)
    await page.goto('/notes/chaos-theory')
    await expect(page.locator('#desk')).toHaveAttribute('data-display-mode', 'map')
    const overview = page.locator('.desk_overview'), source = overview.locator('[data-overview-slot="simulation"] textarea.desk_wbox_body_text_input')
    await expect(source).toContainText('')
    await expect(source).toHaveValue(/r = 3.9/)
    await source.fill('print("CHAOS_CHILD_WORKS")')
    const output = overview.locator('[data-overview-slot="output"]')
    await output.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText('CHAOS_CHILD_WORKS', { timeout: 120000 })
    await page.locator('#head_menu > summary').click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:overview"] > summary').click()
    await expect(source).toHaveValue('print("CHAOS_CHILD_WORKS")')
})

for (const theme of ["default", "fresh", "memory", "vscodium"]) {
    for (const portrait of [false, true]) test(`note reader menu opens and closes in ${theme}, ${portrait ? "portrait" : "landscape"}`, async ({ page }) => {
        await page.addInitScript(theme => localStorage.setItem("jazu_theme", theme), theme)
        if (portrait) await page.setViewportSize({ width: 390, height: 844 })
        const errors: string[] = []; page.on("pageerror", error => errors.push(error.message))
        await page.goto("/notes/chaos-theory")
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
        const side = page.locator(".desk > .desk_side"), heading = page.locator(".desk_overview h1")
        const summary = page.locator("#head_menu > summary")
        const closed = async () => {
            expect(await side.evaluate(node => (node as HTMLElement).inert)).toBe(true)
            if (theme === "vscodium") {
                // This theme retains its activity rail when the sidebar is closed.
                await expect.poll(() => side.evaluate(node => node.getBoundingClientRect().width)).toBeLessThanOrEqual(64)
                const rail = await side.boundingBox(), article = await heading.boundingBox()
                expect(article!.x).toBeGreaterThanOrEqual(rail!.x + rail!.width)
            } else if (portrait) await expect(side).toBeHidden()
            else await expect.poll(() => side.evaluate(node => node.getBoundingClientRect().width)).toBeLessThanOrEqual(2)
        }
        await expect(heading).toBeVisible()
        await closed()
        for (let attempt = 0; attempt < 2; attempt++) {
            await summary.click()
            await expect(side).toBeVisible()
            expect(await side.evaluate(node => (node as HTMLElement).inert)).toBe(false)
            await summary.click()
            await closed()
            await expect(heading).toBeVisible()
        }
        for (const window of await page.locator(".desk > .desk_wbox").all()) await expect(window).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(errors).toEqual([])
    })
}

for (const portrait of [false, true]) test(`Sites opens a note and its menu remains closable in ${portrait ? "portrait" : "landscape"}`, async ({ page }) => {
    if (portrait) await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/privacy")
    await page.locator("#head_menu > summary").click()
    const sites = page.locator('.desk_side_page[data-path="site:pages"]')
    await sites.locator('[data-entry-id="site:/notes"] > details > summary').press("Space")
    await sites.locator('[data-entry-id="site:/notes/chaos-theory"] > details > summary a').click()
    await page.waitForFunction(() => !document.documentElement.hasAttribute("data-spa"))
    await expect(page.locator(".desk_overview h1")).toHaveText("Chaos theory, drawn")
    await expect(page.locator(".desk")).toHaveAttribute("data-display-mode", "map")
    await expect(page.locator(".desk")).toHaveAttribute("data-map-preferred", "")
    if (!portrait) await page.locator("#head_menu > summary").click()
    const closed = async () => portrait ? expect(page.locator(".desk > .desk_side")).toBeHidden() : expect.poll(() => page.locator(".desk > .desk_side").evaluate(node => node.getBoundingClientRect().width)).toBeLessThanOrEqual(2)
    await closed()
    await expect(page.locator(".desk_overview h1")).toBeVisible()
    await page.locator("#head_menu > summary").click()
    await expect(page.locator(".desk > .desk_side")).toBeVisible()
    await page.locator("#head_menu > summary").click()
    await closed()
})

test("video is opt-in, replaces the note body, and restores the same live windows", async ({ page }) => {
    await page.goto("/notes/chaos-theory")
    const source = page.locator('.desk_overview [data-overview-slot="simulation"] textarea.desk_wbox_body_text_input')
    await expect(source).toBeVisible(); await source.fill("print('Retained source')")
    await expect(page.locator(".note_media")).toBeHidden()
    await page.locator("[data-note-video-toggle]").click()
    await expect(page.locator(".note_media")).toBeVisible()
    await expect(page.locator(".desk_overview h1")).toBeVisible()
    await expect(source).toBeHidden()
    await expect(page.locator(".desk_overview .desk_overview_authors")).toBeHidden()
    const pixels = async () => page.locator(".note_media canvas").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
    const first = await pixels(); await page.locator("[data-note-seek]").fill("4"); expect(await pixels()).not.toBe(first)
    await page.locator("[data-note-seek]").fill("0"); expect(await pixels()).toBe(first)
    await page.getByRole("button", { name: "Play", exact: true }).click()
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible()
    await page.locator("[data-note-video-toggle]").click()
    await expect(page.locator(".note_media")).toBeHidden(); await expect(source).toHaveValue("print('Retained source')")
    await page.locator("[data-note-video-toggle]").click()
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible()
    await page.goto("/ja/notes/chaos-theory"); await page.locator("[data-note-video-toggle]").click()
    await expect(page.getByRole("button", { name: "再生", exact: true })).toBeVisible()
})

test("SPA scene routes retain drafts, replace readers and restore ordinary desktop controls", async ({ page }) => {
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message))
    const navigate = async (path: string) => {
        await page.evaluate(path => { const link = document.createElement("a"); link.href = path; document.body.append(link); link.click(); link.remove() }, path)
        await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", path.replace(/^\/ja(?=\/)/, ""))
        await expect(page.locator("html")).not.toHaveAttribute("data-spa", "")
    }
    await page.goto("/")
    const desktop = await page.locator("#desk").elementHandle()
    await page.locator("#head_new").click()
    const draft = page.locator(".desk > .desk_wbox").first(), id = await draft.getAttribute("id")
    await draft.locator('input[type="file"]').first().setInputFiles({ name: "draft.txt", mimeType: "text/plain", buffer: Buffer.from("Original") })
    await draft.locator("textarea.desk_wbox_body_text_input").fill("Keep this draft")
    await navigate("/notes/chaos-theory")
    await expect(page.locator(".desk .note_media")).toHaveCount(1)
    await expect(page.locator(".desk_overview .desk_wbox:visible")).toHaveCount(2)
    await expect(page.locator("#head_new")).toBeEnabled()
    await expect(page.locator(`#${id}`)).toBeHidden()
    await page.locator("[data-note-video-toggle]").click()
    await page.getByRole("button", { name: "Play", exact: true }).click()
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible()
    await navigate("/privacy")
    await expect(page.locator(".desk > .note_media, .desk > .note_scene_heading")).toHaveCount(0)
    await expect(page.locator(".desk")).not.toHaveAttribute("data-fixed", "")
    await expect(page.locator("#head_new")).toBeEnabled()
    await expect(page.locator(".desk > .desk_wbox")).toHaveCount(1)
    await page.locator(`#head_tabs a[href="#${id}"]`).click()
    await expect(page.locator(`#${id} textarea.desk_wbox_body_text_input`)).toHaveValue("Keep this draft")
    await navigate("/ja/notes/chaos-theory")
    await expect(page.locator(".desk .note_media")).toHaveCount(1)
    await expect(page.locator(".note_media")).toBeHidden()
    await page.locator("[data-note-video-toggle]").click()
    await expect(page.getByRole("button", { name: "再生", exact: true })).toBeVisible()
    expect(await desktop!.evaluate(node => node.isConnected)).toBe(true)
    expect(errors).toEqual([])
})

test("1080p frame export produces a playable WebM with an Opus audio track", async ({ page }) => {
    const rate = 48000, samples = rate, wave = Buffer.alloc(44 + samples * 2)
    wave.write("RIFF", 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write("WAVEfmt ", 8)
    wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22)
    wave.writeUInt32LE(rate, 24); wave.writeUInt32LE(rate * 2, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34)
    wave.write("data", 36); wave.writeUInt32LE(samples * 2, 40)
    for (let i = 0; i < samples; i++) wave.writeInt16LE(Math.round(Math.sin(i * 440 * Math.PI * 2 / rate) * 4000), 44 + i * 2)
    await page.route("**/assets/media/scene-test.wav", route => route.fulfill({ contentType: "audio/wav", body: wave }))
    await page.route("**/assets/media/scene-test.svg", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="orange"/></svg>' }))
    await page.route(/\/notes\/chaos-theory\/?$/, async route => {
        const response = await route.fetch(), html = await response.text()
        const replaced = html.replace(/(<script type="application\/json" data-note-timeline="">)([\s\S]*?)(<\/script>)/, (_, open, source, close) => {
            const timeline = JSON.parse(source)
            timeline.segments = [{ ...timeline.segments[0], duration: 1, start: 0, end: 1, audio: "/assets/media/scene-test.wav", image: "/assets/media/scene-test.svg" }]
            timeline.duration = 1
            return open + JSON.stringify(timeline).replace(/</g, "\\u003c") + close
        })
        await route.fulfill({ response, body: replaced })
    })
    await page.goto("/notes/chaos-theory")
    expect(await page.locator("[data-note-timeline]").evaluate(node => JSON.parse(node.textContent!).segments[0].audio)).toBe("/assets/media/scene-test.wav")
    await page.locator("[data-note-video-toggle]").click()
    const download = page.waitForEvent("download", { timeout: 120000 })
    void download.catch(() => {})
    await page.getByRole("button", { name: "Render 1080p video" }).click()
    await expect(page.locator("[data-note-status]")).toHaveText(/Video ready|Could not render video:.*/, { timeout: 120000 })
    await expect(page.locator("[data-note-status]")).toHaveText("Video ready")
    const file = await download
    const bytes = await readFile((await file.path())!)
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
    const video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack()
    expect(video?.displayWidth).toBe(1920); expect(video?.displayHeight).toBe(1080)
    expect(audio?.codec).toBe("opus")
    expect(await video!.computeDuration()).toBeCloseTo(1, 3)
    const last_audio = await new EncodedPacketSink(audio!).getPacket(Infinity)
    expect(last_audio).not.toBeNull()
    // Native decoding can retain the final Opus packet's padding; bound it by
    // the packet stored in this file, while video timing stays frame-exact.
    expect(Math.abs((await input.computeDuration()) - 1)).toBeLessThanOrEqual(last_audio!.duration)
    const signal = await page.evaluate(async data => {
        const context = new OfflineAudioContext(2, 1, 48000)
        const decoded = await context.decodeAudioData(Uint8Array.from(data).buffer)
        return { channels: decoded.numberOfChannels, duration: decoded.duration,
            audible: decoded.getChannelData(0).some(sample => Math.abs(sample) > 0.01) }
    }, Array.from(bytes))
    expect(signal.channels).toBe(2)
    expect(signal.duration).toBeCloseTo(await audio!.computeDuration(), 2)
    expect(signal.audible).toBe(true)
    input.dispose()
    await expect(page.locator("[data-note-status]")).toHaveText("Video ready")
    await page.getByRole("button", { name: "Render 1080p video" }).click()
    await page.getByRole("button", { name: "Cancel", exact: true }).click()
    await expect(page.locator("[data-note-status]")).toHaveText("Render cancelled")
    await expect(page.getByRole("button", { name: "Render 1080p video" })).toBeEnabled()
})

test("unsupported encoders leave the reading view available", async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(window, "VideoEncoder", { value: undefined, configurable: true }) })
    await page.goto("/notes/chaos-theory")
    await page.locator("[data-note-video-toggle]").click()
    await page.getByRole("button", { name: "Render 1080p video" }).click()
    await expect(page.locator("[data-note-status]")).toContainText("requires WebCodecs")
    await page.locator("[data-note-video-toggle]").click()
    await expect(page.locator(".research_view h1")).toBeVisible()
})

test("scene articles and authored source remain readable without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } })
    try {
        const page = await context.newPage()
        await page.goto("http://127.0.0.1:8124/notes/chaos-theory")
        await expect(page.locator(".research_view h1")).toBeVisible()
        await expect(page.locator(".research_window_fallback").first()).toContainText("r = 3.9")
        await expect(page.locator(".research_view")).toContainText("logistic map")
        for (const window of await page.locator(".desk > .desk_wbox").all()) await expect(window).toBeVisible()
        await expect(page.locator(".note_media")).toBeHidden()
    } finally { await context.close() }
})
