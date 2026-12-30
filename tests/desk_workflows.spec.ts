import { PDFDocument, rgb } from "pdf-lib"
import { readFile, mkdir, mkdtemp, writeFile, rm } from "node:fs/promises"
import { join, resolve, sep } from "node:path"
import { parseHTML } from "linkedom"
import { vp8_webm, pcm_wave } from "./fixtures/media.ts"
import { zip_blob } from "../desk/window/folder/files.ts"
import { test, expect } from "./desk_fixture.ts"

test.describe("available local tools while offline", () => {
    test.use({ serviceWorkers: "block" })
    test("loaded converters keep processing files and the banner distinguishes remote requirements", async ({ page, context }) => {
        test.setTimeout(120000)
        for (const [prefix, message] of [["", "Available local tools can keep working"], ["/ja", "利用可能なローカルツール"]]) {
            await context.setOffline(false)
            await page.goto(`${prefix}/desk/csv-to-json`)
            const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
            await input.locator('input[type="file"]').setInputFiles({ name: "online.csv", mimeType: "text/csv", buffer: Buffer.from("name\nOnline\n") })
            await expect(output.getByRole("button", { name: "online.json", exact: true })).toBeVisible()
            await context.setOffline(true)
            await expect(page.locator("#pwa_offline")).toContainText(message)
            await input.locator('input[type="file"]').setInputFiles({ name: "offline.csv", mimeType: "text/csv", buffer: Buffer.from("name\nOffline\n") })
            await expect(output.getByRole("button", { name: "offline.json", exact: true })).toBeVisible()
            await expect(output.locator('.desk_wbox_body_collection')).toHaveAttribute("data-collection-state", "output")
            await output.getByRole("button", { name: "offline.json", exact: true }).click()
            const pending = page.waitForEvent("download"); await output.locator(".desk_wbox_head_download").click()
            expect(JSON.parse(await readFile((await (await pending).path())!, "utf8"))).toEqual([{ name: "Offline" }])
            await context.setOffline(false)
            await expect(page.locator("#pwa_offline")).toHaveCount(0)
        }
    })
})

test("tab grouping follows theme CSS across switches without timed layout retries", async ({ page }) => {
    test.setTimeout(120000)
    await page.addInitScript(() => localStorage.setItem("jazu_theme", "vscodium"))
    await page.goto("/desk/convert")
    const desk = page.locator(".desk")
    await expect(desk).toHaveAttribute("data-tab-groups", "")
    for (const theme of ["memory", "vscodium"]) {
        await page.locator(`#theme_name_${theme}`).evaluate((input: HTMLInputElement) => { input.checked = true; input.dispatchEvent(new Event("change", { bubbles: true })) })
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
        if (theme === "vscodium") await expect(desk).toHaveAttribute("data-tab-groups", "")
        else await expect(desk).not.toHaveAttribute("data-tab-groups", "")
    }
})

test("View File lists ZIP members and downloads their verified contents", async ({ page }) => {
    const zip = zip_blob([{ name: "nested/hello.txt", data: new TextEncoder().encode("hello") }])
    await page.goto("/desk/view")
    await page.locator('.desk_wbox input[type="file"]').setInputFiles({ name: "files.zip", mimeType: "application/zip", buffer: Buffer.from(await zip.arrayBuffer()) })
    const pending = page.waitForEvent("download")
    await page.getByRole("button", { name: "nested/hello.txt (5 B)", exact: true }).click()
    expect(await readFile((await (await pending).path())!, "utf8")).toBe("hello")
})

test("View File retains read-only view mode for uploaded text", async ({ page }) => {
    await page.goto("/desk/view")
    await page.locator('.desk_wbox input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("read only") })
    await expect(page.locator("textarea.desk_wbox_body_text_input")).toHaveValue("read only")
    await expect(page.locator("textarea.desk_wbox_body_text_input")).toHaveAttribute("readonly", "")
})

test("general conversion exposes folder format controls and format labels", async ({ page }) => {
    await page.goto("/desk/convert")
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "table.csv", mimeType: "text/csv", buffer: Buffer.from("name\nAlice\n") })
    await expect(output.locator('.desk_collection_format [role="menuitemradio"]').filter({ hasText: /^JSON$/ })).toHaveCount(1)
    await output.locator(".desk_collection_format > summary").click(); await output.getByRole("menuitemradio", { name: "JSON", exact: true }).click()
    await expect(output.getByRole("button", { name: "table.json", exact: true })).toBeVisible()
    await expect(output).toHaveAttribute("data-name", "JSON Files")
})

test("comparison keeps its updated upload available and moves focus after the original upload", async ({ page }) => {
    await page.goto("/desk/compare")
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "old.txt", mimeType: "text/plain", buffer: Buffer.from("old\n") })
    await expect(output).toHaveClass(/is_focus/)
    await expect(output.locator('input[type="file"]')).toBeVisible()
    await output.locator('input[type="file"]').setInputFiles({ name: "new.txt", mimeType: "text/plain", buffer: Buffer.from("updated\n") })
    await expect(output.locator(".desk_wbox_body_text_input")).toHaveValue("updated\n")
    await expect(output).toHaveAttribute("data-name", "Updated")
})

test("general Edit File retains image edit mode on upload", async ({ page }) => {
    await page.goto("/desk/edit")
    const bytes = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = 8; return canvas.toDataURL().split(",")[1] })
    await page.locator('.desk_wbox input[type="file"]').setInputFiles({ name: "image.png", mimeType: "image/png", buffer: Buffer.from(bytes, "base64") })
    await expect(page.locator(".desk_media_editor")).toBeVisible()
})

test("desktop tool directory opens local workflows in both languages", async ({ page }) => {
    for (const [prefix, label] of [["", "Image to PDF"], ["/ja", "画像をPDFに変換"]]) {
        await page.goto(`${prefix}/desk`)
        const directory = page.locator(".desk_site_map")
        await expect(directory.locator(".landing_contact")).toHaveCount(8)
        await directory.getByRole("link", { name: label, exact: true }).click()
        await expect(page).toHaveURL(new RegExp(`${prefix}/desk/image-to-pdf`))
        await expect(page.locator(".desk_wbox")).toHaveCount(2)
    }
})

test("breadcrumb tool search shows general actions and opens a blank conversion split", async ({ page }) => {
    await page.goto("/")
    await expect(page.locator("#head_path > details.crumb")).toHaveCount(0)
    await page.goto("/desk")
    const children = page.locator("#head_path > details.crumb").last()
    await children.locator("summary").click()
    await expect(children.getByRole("link", { name: "Convert File", exact: true })).toBeVisible()
    await expect(children.getByRole("link", { name: "Edit File", exact: true })).toBeVisible()
    await expect(children.getByRole("link", { name: "View File", exact: true })).toBeVisible()
    await expect(children.getByRole("link", { name: "Compare Files", exact: true })).toBeVisible()
    expect(await children.locator('.list_drop_li:visible > a').allTextContents()).toEqual(['Convert File', 'Edit File', 'View File', 'Compare Files', 'Development', 'Network', 'All tools'].map(label => expect.stringContaining(label)))
    const search = children.getByRole("searchbox")
    await search.fill("png to jpeg")
    await expect(children.getByRole("link", { name: "PNG to JPEG", exact: true })).toBeVisible()
    await expect(children.getByRole("link", { name: "Edit File", exact: true })).toBeHidden()
    await search.fill("")
    await children.getByRole("link", { name: "Convert File", exact: true }).click()
    await expect(page.locator(".desk_wbox")).toHaveCount(2)
    await expect(page.locator(".desk_wbox").nth(1)).toHaveAttribute("data-split", "1")
    await expect(page.locator(".desk_wbox").nth(1)).toHaveAttribute("data-mime", "")
})

test("menu divider resizes with windows and on an empty desk", async ({ page }) => {
    await page.goto("/desk")
    await expect(page.locator(".desk")).toHaveAttribute("data-map-ready", "")
    await page.locator("#head_tabs > a[data-desk-tab]").first().click()
    await page.locator("#head_menu > summary").click()
    const side = page.locator(".desk_side"), divider = page.getByRole("separator", { name: "Resize menu", exact: true })
    const before = (await side.boundingBox())!.width, gap = (await divider.boundingBox())!
    await page.mouse.move(gap.x + gap.width / 2, gap.y + 50)
    await page.mouse.down(); await page.mouse.move(gap.x + gap.width / 2 + 100, gap.y + 50); await page.mouse.up()
    await expect.poll(async () => (await side.boundingBox())!.width).toBeGreaterThan(before + 80)
    await divider.focus(); await page.keyboard.press("ArrowLeft")
    await expect.poll(async () => (await side.boundingBox())!.width).toBeLessThan(before + 90)
    await page.keyboard.press("Control+Backspace")
    await expect(page.locator(".desk_wbox")).toHaveCount(0)
    const empty = (await side.boundingBox())!.width
    await divider.focus(); await page.keyboard.press("ArrowRight")
    await expect.poll(async () => (await side.boundingBox())!.width).toBeGreaterThan(empty + 10)
})

test("account icons, passkey group and Computes items share menu geometry in both themes", async ({ page }) => {
    await page.route("**/api/_/session**", route => route.fulfill({ json: { user: { email: "ui@example.com", name: "UI", role: "client" }, csrf: "ui", google_enabled: true } }))
    await page.route("**/api/_/auth/passkeys", route => route.fulfill({ json: { keys: [{ id: "ui-key", name: "Laptop", created_at: 0 }], recent: true, owner_locked: false } }))
    await page.goto("/desk")
    await page.locator("#head_div > summary").click()
    for (const name of ["Blogs", "Projects"]) await expect(page.locator("#head_div").getByRole("link", { name, exact: true }).locator(".list_drop_icon")).not.toBeEmpty()
    await page.locator("#head_div > summary").click()
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    const router = page.locator("[data-router-id]").first()
    await expect(router.locator(":scope > .desk_side_item_box > .desk_side_item_body > form")).toHaveCount(0)
    await router.locator(":scope > details > summary").click()
    await expect(router.locator(":scope > .desk_side_item_box > .desk_side_item_body > form")).toBeVisible()
    await expect(router.locator(".desk_side_item_sub .desk_side_item")).toHaveCount(1)
    await expect(page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] .desk_menu_tab_icon')).not.toBeEmpty()
    await page.locator("#head_account > summary").click()
    await page.getByRole("button", { name: "Passkeys", exact: true }).click()
    const panel = page.locator("#account_passkeys")
    await expect(panel.locator(".account_passkey")).toHaveCount(1)
    for (const label of ["Add Passkey", "Verify passkey"]) await expect(panel.getByRole("button", { name: label, exact: true }).locator(".list_drop_icon")).not.toBeEmpty()
    expect(await panel.locator(".account_passkey .list_drop_icon").textContent()).not.toBe("ðŸ”‘")
    for (const theme of ["default", "memory"]) {
        await page.locator("#head_theme > summary").click()
        await page.locator(`label[for="theme_name_${theme}"]`).click()
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
        await expect(page.locator("html")).toHaveClass(/theme_ready/)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
        await page.evaluate(() => document.fonts.ready)
        await page.locator("#head_account > summary").click()
        expect(await panel.locator(".account_passkey .list_drop_icon").evaluate(node => getComputedStyle(node).fontFamily)).toContain("Jasouza")
        const buttons = page.locator('#head_account .list_drop_li > button:not(.account_passkey_remove):visible')
        await expect.poll(() => buttons.evaluateAll(nodes => new Set(nodes.map(node => Math.round(node.getBoundingClientRect().height))).size)).toBe(1)
        expect(await panel.evaluate(node => parseFloat(getComputedStyle(node).borderRadius))).toBeGreaterThan(0)
        await page.screenshot({ path: `.cache/desk-browser-results/menu-ui-${theme}.png` })
    }
})

test("layout refreshes retain header tab nodes and grouping follows theme activation", async ({ page }) => {
    test.setTimeout(120000)
    await page.goto("/desk")
    await page.keyboard.press("Control+Enter")
    const desk = page.locator(".desk[data-runtime]")
    await expect(page.locator(".desk_wbox:visible").last()).toBeVisible()
    const theme = async (name: string) => {
        await page.locator(`#theme_name_${name}`).evaluate(input => { (input as HTMLInputElement).checked = true; input.dispatchEvent(new Event("change", { bubbles: true })) })
        await expect(page.locator("html")).toHaveAttribute("data-theme", name)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
    }
    await theme("vscodium")
    await expect(desk).toHaveAttribute("data-tab-groups", "")
    await expect(page.locator(".desk_wbox_tabs").first()).toBeVisible()
    await theme("default")
    await expect(desk).not.toHaveAttribute("data-tab-groups", "")
    await expect(page.locator(".desk_wbox_tabs")).toHaveCount(0)
    await page.evaluate(() => {
        ;(window as any).layoutTabs = [...document.querySelectorAll('#head_tabs [data-desk-tab] .head_tab_name')]
        ;(window as any).layoutEvents = 0
        document.addEventListener("jazu:desk:change", () => (window as any).layoutEvents++)
    })
    for (const width of [1320, 1440]) {
        const before = await page.evaluate(() => (window as any).layoutEvents as number)
        await page.setViewportSize({ width, height: 1000 })
        await expect.poll(() => page.evaluate(() => (window as any).layoutEvents as number)).toBeGreaterThan(before)
        expect(await page.evaluate(() => (window as any).layoutTabs.every((node: Element, index: number) => node === document.querySelectorAll('#head_tabs [data-desk-tab] .head_tab_name')[index]))).toBe(true)
    }
    await page.locator('.desk_wbox').last().locator('input[type="file"]:not([webkitdirectory])').setInputFiles({ name: "renamed.txt", mimeType: "text/plain", buffer: Buffer.from("Header updates follow the document.\n") })
    await expect(page.locator('#head_tabs [data-desk-tab] .head_tab_name').last()).toHaveText("renamed.txt")
    expect(await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('#head_tabs [data-desk-tab] .head_tab_name')], prior = (window as any).layoutTabs as Element[]
        return nodes.slice(0, -1).every((node, index) => node === prior[index]) && nodes.at(-1) !== prior.at(-1)
    })).toBe(true)
})

test("sidebar content changes do not rearrange windows and map toggles still update the layout", async ({ page }) => {
    await page.goto("/desk/png-to-jpeg")
    const desk = page.locator(".desk[data-runtime]")
    await expect(desk).toHaveAttribute("data-map-ready", "")
    await expect(page.locator("html")).not.toHaveAttribute("data-skeleton", /.+/, { timeout: 12000 })
    await page.locator("#head_menu > summary").click()
    await expect(page.locator(".desk_side")).toBeVisible()
    const changes = await page.evaluate(async () => {
        // Let opening the drawer apply its own legitimate layout change first.
        for (let frame = 0; frame < 8; frame++) await new Promise<void>(done => requestAnimationFrame(() => done()))
        let events = 0
        const changed = () => { events++ }
        document.addEventListener("jazu:desk:change", changed)
        const page = document.querySelector('.desk_side_page:not([hidden])')!, probe = document.createElement("span")
        page.append(probe)
        for (let frame = 0; frame < 8; frame++) await new Promise<void>(done => requestAnimationFrame(() => done()))
        document.removeEventListener("jazu:desk:change", changed); probe.remove()
        return events
    })
    expect(changes).toBe(0)
    await page.locator('.desk_side_tabs_drop[data-path="site:pages"] > summary').click()
    const toggle = page.locator(".desk_side_mode")
    await toggle.click()
    await expect(desk).toHaveAttribute("data-display-mode", "map")
    await expect(page.locator(".desk_wbox:visible")).toHaveCount(0)
    await toggle.click()
    await expect(desk).toHaveAttribute("data-display-mode", "window")
    await expect(page.locator(".desk_wbox:visible")).toHaveCount(2)
})

test("image editor route opens a live split and applies crop, flip and size", async ({ page }) => {
    await page.goto("/desk/image-editor")
    await expect(page.locator(".desk_wbox")).toHaveCount(2)
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 20; canvas.height = 10; return canvas.toDataURL().split(",")[1] })
    const parent = page.locator(".desk_wbox").first(), child = page.locator(".desk_wbox").nth(1)
    await parent.locator('input[type="file"]').setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") })
    const form = child.getByRole("form", { name: "Media editor" })
    await expect(form).toBeVisible()
    await form.getByText("Crop", { exact: true }).click()
    await form.getByText("Rotation", { exact: true }).click()
    await form.locator('[name="image_crop"]').fill("0,0,10,10")
    await form.locator('[name="image_width"]').fill("30")
    await form.locator('[name="image_flip"]').fill("horizontal")
    await form.getByRole("button", { name: "Apply edits" }).click()
    await expect.poll(() => child.locator("img").evaluate(async image => { await (image as HTMLImageElement).decode(); return [(image as HTMLImageElement).naturalWidth, (image as HTMLImageElement).naturalHeight] })).toEqual([30, 30])
    await expect(parent.locator("img")).toHaveJSProperty("naturalWidth", 20)
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    await expect(page.locator('.desk_conversion_menu .desk_settings_item')).toHaveCount(6)
    await expect(page.locator('[data-options-for="desk:conversion"]')).toHaveCount(0)
    await page.screenshot({ path: ".cache/ui-improvement-image-settings.png" })
})

test("graphical crop, live pixels and edit history stay synchronized across export", async ({ page }) => {
    await page.goto("/desk/image-editor")
    const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = 100; canvas.height = 50
        const context = canvas.getContext("2d")!; context.fillStyle = "red"; context.fillRect(0, 0, 50, 50); context.fillStyle = "blue"; context.fillRect(50, 0, 50, 50)
        return canvas.toDataURL().split(",")[1]
    })
    const input = page.locator(".desk_wbox").first(), child = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "halves.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") })
    const form = child.getByRole("form", { name: "Media editor" }), visual = child.locator(".desk_visual_editor")
    await expect(visual).toHaveAttribute("data-ready", "true")
    await expect(form.getByRole("button", { name: "Undo", exact: true })).toBeDisabled()
    await form.getByText("Crop", { exact: true }).click()
    await form.locator('[name="image_crop"]').fill("0,0,50,50")
    await form.locator('[name="image_crop"]').press("Tab")
    const selection = visual.getByRole("group", { name: "Move crop selection" })
    await selection.focus()
    for (let i = 0; i < 5; i++) await selection.press("Shift+ArrowRight")
    await expect(form.locator('[name="image_crop"]')).toHaveValue("50,0,50,50")
    const blue = await visual.getByLabel("Live preview", { exact: true }).evaluate(canvas => Array.from((canvas as HTMLCanvasElement).getContext("2d")!.getImageData(10, 10, 1, 1).data))
    expect(blue).toEqual([0, 0, 255, 255])
    await form.getByRole("button", { name: "Undo", exact: true }).click()
    await expect(form.locator('[name="image_crop"]')).toHaveValue("40,0,50,50")
    await form.getByRole("button", { name: "Redo", exact: true }).click()
    await form.getByRole("button", { name: "Apply edits", exact: true }).click()
    await expect.poll(() => child.locator("img").evaluate(async image => {
        const source = image as HTMLImageElement; await source.decode()
        const canvas = document.createElement("canvas"); canvas.width = source.naturalWidth; canvas.height = source.naturalHeight
        const context = canvas.getContext("2d")!; context.drawImage(source, 0, 0)
        return { width: canvas.width, pixel: Array.from(context.getImageData(10, 10, 1, 1).data) }
    })).toEqual({ width: 50, pixel: [0, 0, 255, 255] })
    await form.getByRole("button", { name: "Undo", exact: true }).click()
    await expect(form.locator('[name="image_crop"]')).toHaveValue("40,0,50,50")
    await expect(input.locator("img")).toHaveJSProperty("naturalWidth", 100)
    await form.getByRole("button", { name: "Reset edits", exact: true }).click()
    await expect(form.locator('[name="image_crop"]')).toHaveValue("")
    await expect(visual.getByLabel("Live preview", { exact: true })).toHaveJSProperty("width", 100)
    const stage = await visual.locator(".desk_crop_stage").boundingBox(), handle = await visual.getByRole("button", { name: "Resize crop selection", exact: true }).boundingBox()
    expect(stage).not.toBeNull(); expect(handle).not.toBeNull()
    await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2)
    await page.mouse.down(); await page.mouse.move(handle!.x + handle!.width / 2 - stage!.width / 2, handle!.y + handle!.height / 2, { steps: 4 }); await page.mouse.up()
    await expect(form.locator('[name="image_crop"]')).toHaveValue("0,0,50,50")
    await form.getByRole("button", { name: "Undo", exact: true }).click()
    await expect(form.locator('[name="image_crop"]')).toHaveValue("")
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    const menu = page.locator(".desk_conversion_menu")
    await menu.locator('[name="image_width"]').fill("60")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await expect(child.locator("img")).toHaveJSProperty("naturalWidth", 60)
    await expect(form.locator('[name="image_width"]')).toHaveValue("60")
    await form.getByRole("button", { name: "Undo", exact: true }).click()
    await expect(form.locator('[name="image_width"]')).toHaveValue("0")
    await page.screenshot({ path: ".cache/media-editor-image.png" })
})

test("audio editor waveform selection exports actual trim, gain and fades", async ({ page }) => {
    test.setTimeout(120000)
    await page.addInitScript(() => {
        const create = URL.createObjectURL.bind(URL), blobs = new Map<string, Blob>()
        ;(window as any).mediaTestBlobs = blobs
        URL.createObjectURL = blob => { const url = create(blob); if (blob instanceof Blob) blobs.set(url, blob); return url }
    })
    await page.goto("/desk/audio-editor")
    const input = page.locator(".desk_wbox").first(), child = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "signal.wav", mimeType: "audio/wav", buffer: pcm_wave() })
    const form = child.getByRole("form", { name: "Media editor" }), waveform = child.locator(".desk_waveform_editor")
    await expect(waveform).toHaveAttribute("data-ready", "true", { timeout: 60000 })
    const canvas = waveform.locator("canvas"), bounds = await canvas.boundingBox()
    expect(bounds).not.toBeNull()
    await page.mouse.move(bounds!.x + bounds!.width / 8, bounds!.y + bounds!.height / 2)
    await page.mouse.down(); await page.mouse.move(bounds!.x + bounds!.width * 5 / 8, bounds!.y + bounds!.height / 2, { steps: 5 }); await page.mouse.up()
    await expect(form.locator('[name="media_start"]')).toHaveValue("0.25")
    await expect(form.locator('[name="media_duration"]')).toHaveValue("1.00")
    await form.getByText("Audio", { exact: true }).click()
    await form.locator('[name="media_gain"]').fill("-6")
    await form.locator('[name="media_fade_in"]').fill("0.2")
    await form.locator('[name="media_fade_out"]').fill("0.2")
    await form.getByRole("button", { name: "Apply edits", exact: true }).click()
    const output = child.locator(".desk_media_workspace > .desk_wbox_body_media audio")
    await expect.poll(() => output.evaluate(audio => (audio as HTMLAudioElement).duration), { timeout: 60000 }).toBeLessThan(1.1)
    const samples = await output.evaluate(async audio => {
        const blob = (window as any).mediaTestBlobs.get((audio as HTMLAudioElement).src) as Blob
        const bytes = await blob.arrayBuffer(), context = new OfflineAudioContext(1, 1, 16000), decoded = await context.decodeAudioData(bytes), data = decoded.getChannelData(0)
        const rms = (from: number, to: number): number => { const part = data.slice(Math.round(from * decoded.sampleRate), Math.round(to * decoded.sampleRate)); return Math.sqrt(part.reduce((sum, sample) => sum + sample * sample, 0) / part.length) }
        return { duration: decoded.duration, start: rms(0, .04), middle: rms(.3, .7), end: rms(.96, .99) }
    })
    expect(samples.duration).toBeCloseTo(1, 1); expect(samples.middle).toBeGreaterThan(.07); expect(samples.middle).toBeLessThan(.11)
    expect(samples.start).toBeLessThan(samples.middle / 2); expect(samples.end).toBeLessThan(samples.middle / 2)
    await expect(waveform).toHaveAttribute("data-ready", "true")
    await expect(waveform.getByRole("slider", { name: "Selection start (seconds)", exact: true })).toHaveValue("0.25")
    await form.getByRole("button", { name: "Undo", exact: true }).click()
    await expect(form.locator('[name="media_fade_out"]')).toHaveValue("0")
    await page.screenshot({ path: ".cache/media-editor-audio.png" })
})

test("Japanese image editing exposes localized controls on a narrow screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/ja/desk/image-editor")
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = 20; return canvas.toDataURL().split(",")[1] })
    await page.locator('.desk_wbox input[type="file"]').first().setInputFiles({ name: "small.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") })
    const child = page.locator(".desk_wbox").nth(1), form = child.getByRole("form", { name: "メディア編集" })
    await expect(child.locator(".desk_visual_editor")).toHaveAttribute("data-ready", "true")
    await expect(form.getByRole("button", { name: "編集を適用", exact: true })).toBeVisible()
    await expect(child.getByRole("button", { name: "切り抜き範囲のサイズ変更", exact: true })).toBeVisible()
    await child.getByRole("button", { name: "切り抜き範囲のサイズ変更", exact: true }).press("Shift+ArrowLeft")
    await form.getByText("切り抜き", { exact: true }).click()
    await expect(form.locator('[name="image_crop"]')).toHaveValue("0,0,10,20")
    expect(await child.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: ".cache/media-editor-phone.png" })
})

test("PDF merge has two inputs and one output that follows replacement input", async ({ page }) => {
    await page.goto("/desk/pdf-merge")
    await expect(page.locator(".desk_wbox")).toHaveCount(3)
    const inputs = page.locator(".desk_wbox"), output = inputs.nth(2)
    for (let i = 0; i < 2; i++) {
        const pdf = await PDFDocument.create(); pdf.addPage([100 + i * 100, 300])
        await inputs.nth(i).locator('input[type="file"]').setInputFiles({ name: `input${i}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) })
    }
    await expect(output.locator('[data-pdf-ready="true"]')).toBeVisible()
    const pending = page.waitForEvent("download")
    await output.getByRole("link", { name: "Download PDF", exact: true }).click()
    const pdf = await PDFDocument.load(await readFile((await (await pending).path())!))
    expect(pdf.getPages().map(page => page.getWidth())).toEqual([100, 200])
    const replacement = await PDFDocument.create(); replacement.addPage([450, 500])
    await page.evaluate(async bytes => {
        const handle = await (await navigator.storage.getDirectory()).getFileHandle("replacement.pdf", { create: true }), writer = await handle.createWritable()
        await writer.write(new Uint8Array(bytes)); await writer.close()
    }, Array.from(await replacement.save()))
    const old_url = await output.getByRole("link", { name: "Download PDF", exact: true }).getAttribute("href")
    const path = inputs.nth(1).locator(".desk_wbox_head_path")
    await path.fill("file:///home/user/replacement.pdf"); await path.press("Enter")
    await expect(output.locator('[data-pdf-ready="true"]')).toBeVisible()
    await expect(output.getByRole("link", { name: "Download PDF", exact: true })).not.toHaveAttribute("href", old_url!)
    const updated = page.waitForEvent("download")
    await output.getByRole("link", { name: "Download PDF", exact: true }).click()
    const next = await PDFDocument.load(await readFile((await (await updated).path())!))
    expect(next.getPages().map(page => page.getWidth())).toEqual([100, 450])
})

test("real FFmpeg converts WAV to MP3 with encoded audio bytes", async ({ page }) => {
    test.setTimeout(120000)
    await page.addInitScript(() => {
        const create = URL.createObjectURL.bind(URL)
        URL.createObjectURL = blob => {
            if (blob instanceof Blob && blob.type === "audio/mpeg") (window as any).convertedAudio = blob
            return create(blob)
        }
    })
    await page.goto("/desk/wav-to-mp3")
    const wav = Buffer.alloc(44 + 8000 * 2)
    wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(16000, 40)
    await page.locator('.desk_wbox input[type="file"]').first().setInputFiles({ name: "tone.wav", mimeType: "audio/wav", buffer: wav })
    const child = page.locator(".desk_wbox").nth(1)
    await expect(child.getByRole("button", { name: "tone.mp3", exact: true })).toBeEnabled({ timeout: 90000 })
    await child.getByRole("button", { name: "tone.mp3", exact: true }).click()
    await expect(child.locator("audio")).toHaveJSProperty("readyState", 4)
    const result = await page.evaluate(async () => {
        const blob = (window as any).convertedAudio as Blob, bytes = new Uint8Array(await blob.arrayBuffer())
        return { mime: blob.type, size: bytes.length, riff: new TextDecoder().decode(bytes.slice(0, 4)) }
    })
    expect(result.mime).toBe("audio/mpeg"); expect(result.size).toBeGreaterThan(100); expect(result.riff).not.toBe("RIFF")
})

test("GIF to MP4 pads odd image dimensions and returns a real H.264 video", async ({ page }) => {
    test.setTimeout(120000)
    await page.goto("/desk/gif-to-mp4")
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "pixel.gif", mimeType: "image/gif", buffer: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64") })
    await expect(output.getByRole("button", { name: "pixel.mp4", exact: true })).toBeVisible({ timeout: 90000 })
    await output.getByRole("button", { name: "pixel.mp4", exact: true }).click()
    await expect.poll(() => output.locator("video").evaluate(video => [(video as HTMLVideoElement).videoWidth, (video as HTMLVideoElement).videoHeight])).toEqual([2, 2])
    const pending = page.waitForEvent("download"); await output.locator(".desk_wbox_head_download").click()
    const bytes = await readFile((await (await pending).path())!)
    expect(bytes.subarray(4, 8).toString()).toBe("ftyp"); expect(bytes.length).toBeGreaterThan(100)
})

test("network route maps default router and computer and persists Internet setting", async ({ page }) => {
    await page.goto("/desk/network")
    await expect(page.locator(".desk")).toHaveAttribute("data-display-mode", "map")
    await expect(page.locator(".desk_map_view")).toContainText("Shared Computer")
    await expect(page.locator(".desk_map_view")).toContainText("192.168.1.2")
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    const router = page.locator('[data-router-id="router-1"]')
    await router.locator(":scope > details > summary").click()
    await router.getByLabel("Internet", { exact: true }).uncheck()
    await expect(router.locator(":scope > details > .desk_side_item_body > .desk_side_item_info")).toContainText("Internet: disabled")
    await page.reload()
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    await router.locator(":scope > details > summary").click()
    await expect(router.getByLabel("Internet", { exact: true })).not.toBeChecked()
})

test("video trimmer transcodes real WebM frames to a trimmed MP4", async ({ page }) => {
    test.setTimeout(120000)
    await page.goto("/desk/video-trimmer")
    const bytes = await vp8_webm(page, 64, 64, 12, .1)
    await page.locator('.desk_wbox input[type="file"]').first().setInputFiles({ name: "frames.webm", mimeType: "video/webm", buffer: Buffer.from(bytes) })
    const child = page.locator(".desk_wbox").nth(1), form = child.getByRole("form", { name: "Media editor" })
    await expect(form).toBeVisible({ timeout: 60000 })
    await page.locator(".desk_wbox").first().locator("video").dispatchEvent("error")
    await expect(page.locator(".desk_wbox").first().getByRole("status")).toContainText("Preview unavailable")
    await form.locator('[name="media_start"]').fill("0.2")
    await form.locator('[name="media_duration"]').fill("0.4")
    await form.getByRole("button", { name: "Apply edits" }).click()
    await expect.poll(() => child.locator("video").evaluate(video => (video as HTMLVideoElement).duration), { timeout: 60000 }).toBeLessThan(0.6)
    await expect(child).toHaveAttribute("data-converted", "ffmpeg-webm-mp4")
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    const menu = page.locator(".desk_conversion_menu")
    await menu.locator('[name="media_start"]').fill("20")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await expect(child.getByRole("status")).toContainText("Conversion failed", { timeout: 60000 })
    await expect(child.locator(".desk_wbox_head_download")).toBeDisabled()
    await menu.locator('[name="media_start"]').fill("0.2")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await expect.poll(() => child.locator("video").evaluate(video => (video as HTMLVideoElement).duration), { timeout: 60000 }).toBeLessThan(0.6)
})

test("Development starts empty and runs only after Save", async ({ page }) => {
    test.setTimeout(180000)
    await page.goto("/desk/development")
    const codebase = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await expect(codebase.locator(".desk_wbox_body_collection")).toBeVisible()
    await expect(codebase.locator(".desk_folder_grid > li")).toHaveCount(0)
    await expect(codebase.getByRole("button", { name: "New file", exact: true })).toBeVisible()
    await expect(output.getByRole("button", { name: "Restart after saving codebase files", exact: true })).toHaveAttribute("aria-pressed", "true")
    await expect(output.locator(".desk_program_run")).toHaveCount(0)
    await codebase.locator('input[type="file"]:not([webkitdirectory])').setInputFiles({ name: "main.py", mimeType: "text/x-python", buffer: Buffer.from('print("UPLOADED_MAIN")\n') })
    await expect(codebase.getByRole("button", { name: "main.py", exact: true })).toHaveCount(1)
    await expect(output.locator('.desk_program_run')).toHaveCount(0)
    await codebase.getByRole('button', { name: 'main.py', exact: true }).click()
    await codebase.locator('.desk_wbox_head_save').click()
    await expect(codebase.getByRole('dialog')).toHaveCount(0)
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText('UPLOADED_MAIN', { timeout: 60000 })
    await codebase.locator('[data-navigation="previous"]').click()
    await codebase.locator('input[type="file"]:not([webkitdirectory])').setInputFiles([
        { name: "index.html", mimeType: "text/html", buffer: Buffer.from('<link rel="stylesheet" href="style.css"><h1>Project display</h1><img src="pixel.gif"><script src="main.js"></script>') },
        { name: "style.css", mimeType: "text/css", buffer: Buffer.from('h1 { color: rgb(12, 34, 56) }') },
        { name: "main.js", mimeType: "text/javascript", buffer: Buffer.from('console.log("PROJECT_HTML")') },
        { name: "pixel.gif", mimeType: "image/gif", buffer: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64") },
    ])
    await output.getByRole('button', { name: 'Restart', exact: true }).click()
    await expect(output.locator('.desk_program_run[open]').getByRole("log")).toContainText("PROJECT_HTML", { timeout: 30000 })
    await output.getByRole("tab", { name: "index.html", exact: true }).click()
    await expect(page.frameLocator(".desk_program_frame_host iframe").locator("h1")).toHaveText("Project display")
    await expect(page.frameLocator(".desk_program_frame_host iframe").locator("h1")).toHaveCSS("color", "rgb(12, 34, 56)")
    await expect.poll(() => page.frameLocator(".desk_program_frame_host iframe").locator("img").evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(1)
})

test("Development folder uploads preserve src files and run their entrypoint", async ({ page }) => {
    test.setTimeout(180000)
    const base = resolve('.cache/desk-browser-inputs')
    await mkdir(base, { recursive: true })
    const folder = await mkdtemp(join(base, 'codebase-'))
    try {
        await mkdir(join(folder, 'src'))
        await writeFile(join(folder, 'src/main.py'), 'import helper\nprint("FOLDER", helper.value)\n')
        await writeFile(join(folder, 'src/helper.py'), 'value = 42\n')
        await page.goto('/desk/development')
        const codebase = page.locator('.desk_wbox').first(), output = page.locator('.desk_wbox').nth(1)
        await expect(codebase.locator('.desk_folder_grid > li')).toHaveCount(0)
        await codebase.locator('input[webkitdirectory]').setInputFiles(folder)
        await expect(codebase.getByRole('button', { name: 'src', exact: true })).toBeVisible()
        await expect(codebase.getByRole('button', { name: 'main.py', exact: true })).toHaveCount(0)
        await expect(output.locator('.desk_program_run')).toHaveCount(0)
        await output.getByRole('button', { name: 'Start', exact: true }).click()
        await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText('FOLDER 42', { timeout: 120000 })
    } finally {
        if (!folder.startsWith(base + sep)) throw new Error('Project fixture escaped its input directory')
        await rm(folder, { recursive: true, force: true })
    }
})

test("Development saves new main.py directly before its first run", async ({ page }) => {
    test.setTimeout(180000)
    await page.goto('/desk/development')
    const codebase = page.locator('.desk_wbox').first(), output = page.locator('.desk_wbox').nth(1)
    await codebase.getByRole('button', { name: 'New file', exact: true }).click()
    const dialog = codebase.getByRole('dialog', { name: 'New file', exact: true })
    await dialog.getByRole('textbox').fill('main.py')
    await dialog.locator('button[type="submit"]').click()
    await expect(codebase.getByRole('button', { name: 'main.py', exact: true })).toHaveCount(1)
    await codebase.getByRole('button', { name: 'main.py', exact: true }).click()
    await expect(codebase.locator('.desk_wbox_head_mime > summary')).toHaveText('text/x-python')
    await codebase.locator('textarea.desk_wbox_body_text_input').fill('print("CREATED_ENTRY")\n')
    await page.waitForTimeout(900)
    await expect(output.locator('.desk_program_run')).toHaveCount(0)
    await codebase.locator('.desk_wbox_head_save').click()
    await expect(codebase.getByRole('dialog')).toHaveCount(0)
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText('CREATED_ENTRY', { timeout: 120000 })
    await codebase.locator('textarea.desk_wbox_body_text_input').fill('print("SAVED_AGAIN")\n')
    await page.waitForTimeout(900)
    await expect(output.locator('.desk_program_run')).toHaveCount(1)
    await codebase.locator('textarea.desk_wbox_body_text_input').press('Control+s')
    await expect(codebase.locator('.desk_wbox_head_save')).not.toHaveClass(/is_dirty/)
    await codebase.locator('textarea.desk_wbox_body_text_input').fill('print("UNSAVED_AFTER_SAVE")\n')
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText('SAVED_AGAIN', { timeout: 60000 })
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).not.toContainText('UNSAVED_AFTER_SAVE')
    await expect(output.locator('.desk_program_run')).toHaveCount(2)
})

test("HTML starts explicitly, evaluates JavaScript and keeps its display alive between view modes", async ({ page }) => {
    await page.goto("/desk/html")
    const output = page.locator(".desk_wbox").nth(1)
    await expect(output.locator('.desk_program_run')).toHaveCount(0)
    await expect(output.getByRole('textbox', { name: 'JavaScript expression or command' })).toBeDisabled()
    await output.getByRole("button", { name: "Start", exact: true }).click()
    await expect(output.locator('.desk_program_run')).toHaveCount(1)
    await expect(output.getByRole("log")).toContainText("Hello, world!")
    const input = output.getByRole("textbox", { name: "JavaScript expression or command" })
    await input.fill('document.querySelector("h1").textContent = "Retained display"'); await input.press("Enter")
    await expect(output.getByRole("log")).toContainText("Retained display")
    await output.getByRole("tab", { name: "code.html", exact: true }).click()
    const frame = page.frameLocator(".desk_program_frame_host iframe")
    await expect(frame.locator("h1")).toHaveText("Retained display")
    await output.getByRole("tab", { name: "Reference", exact: true }).click()
    await output.getByRole("tab", { name: "code.html", exact: true }).click()
    await expect(frame.locator("h1")).toHaveText("Retained display")
    await output.locator('.desk_wbox_head_split').click()
    const second = page.locator('.desk_wbox').nth(2)
    await second.locator('[data-mode="view"]').click()
    await expect(second.locator('.desk_program_run')).toHaveCount(1)
    await second.getByRole("tab", { name: "code.html", exact: true }).click()
    await output.getByRole("tab", { name: "Console", exact: true }).click()
    await expect(frame.locator("h1")).toHaveText("Retained display")
    await second.locator('[data-mode="edit"]').click()
    await second.locator('[data-mode="view"]').click()
    await expect(second.locator('.desk_program_run')).toHaveCount(1)
    await second.getByRole("tab", { name: "code.html", exact: true }).click()
    await expect(frame.locator("h1")).toHaveText("Retained display")
    await page.screenshot({ path: '.cache/program-console-and-display.png' })
    await second.getByRole("tab", { name: "Console", exact: true }).click()
    await page.keyboard.press("Control+Backspace")
    await expect(page.locator('.desk_wbox')).toHaveCount(2)
    await output.getByRole("tab", { name: "code.html", exact: true }).click()
    await expect(frame.locator("h1")).toHaveText("Retained display")
    await output.getByRole("tab", { name: "Console", exact: true }).click()
    await output.getByRole("button", { name: /^Clear logs/ }).click()
    await expect(output.locator('.desk_program_run')).toHaveCount(1)
    await input.fill('throw new Error("console failure")'); await input.press("Enter")
    await expect(output.getByRole("button", { name: "Errors (1)", exact: true })).toBeVisible()
    await output.getByRole("button", { name: "Stop", exact: true }).click()
    await expect(output.locator('.desk_program_run')).toHaveAttribute("data-phase", "stopped")
    await expect(input).toBeDisabled()
    await output.getByRole("button", { name: "Start", exact: true }).click()
    await expect(output.locator('.desk_program_run')).toHaveCount(2)
    await expect(output.locator('.desk_program_run[open]')).toHaveCount(1)
})

test("program chrome separates logs, tabs, command coloring and overlaid badges", async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/desk/html')
    const output = page.locator('.desk_wbox').nth(1), filter = output.getByRole('button', { name: /^Errors/ })
    const width = await filter.evaluate(node => node.getBoundingClientRect().width)
    await output.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(output.getByRole('log')).toContainText('Hello, world!')
    const command = output.getByRole('textbox', { name: 'JavaScript expression or command' })
    await command.fill('throw new Error("colored command")')
    await expect(output.locator('.desk_program_command .tok_keyword').first()).toHaveText('throw')
    await command.press('Enter')
    await expect(filter).toHaveAccessibleName('Errors (1)')
    expect(await filter.evaluate(node => node.getBoundingClientRect().width)).toBe(width)
    await expect(filter.locator('.desk_program_badge')).toHaveCSS('position', 'absolute')
    await expect(output.locator('.desk_program_dock')).toHaveCSS('border-top-style', 'solid')
    await expect(output.getByRole('tab', { name: 'Reference', exact: true })).toBeVisible()
    await output.getByRole('button', { name: 'Restart', exact: true }).click()
    await expect(output.locator('.desk_program_run')).toHaveCount(2)
    await expect(output.locator('.desk_program_run').nth(1)).toHaveCSS('border-top-style', 'solid')
    expect(await output.locator('.desk_program_run > summary').first().evaluate(node => parseFloat(getComputedStyle(node).opacity))).toBeLessThan(1)
    await page.screenshot({ path: '.cache/desk-polish-program.png' })
})

test("notification counts overlay the bell without changing its size", async ({ page }) => {
    await page.goto('/desk/html')
    const bell = page.locator('#head_tray_notices > summary'), width = await bell.evaluate(node => node.getBoundingClientRect().width)
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('jazu:notice', { detail: { key: 'layout-check', title: 'Layout check', body: 'Unread notification' } })))
    await expect(bell).toHaveAttribute('data-count')
    expect(await bell.evaluate(node => node.getBoundingClientRect().width)).toBe(width)
    const badge = await bell.evaluate(node => { const style = getComputedStyle(node, '::after'); return { position: style.position, right: parseFloat(style.right), top: parseFloat(style.top), radius: style.borderRadius } })
    expect(badge.position).toBe('absolute'); expect(badge.right).toBeLessThan(2); expect(badge.top).toBeLessThan(2); expect(badge.radius).toBe('50%')
    await bell.click(); await expect(bell).not.toHaveAttribute('data-count')
})

for (const prefix of ['', '/ja']) test(`pending tool navigation keeps breadcrumb labels separated ${prefix || 'English'}`, async ({ page }) => {
    await page.goto(`${prefix}/desk/html`)
    let release!: () => void
    const gate = new Promise<void>(done => { release = done })
    await page.route(`**${prefix}/desk/png-to-jpeg/index.json`, async route => { const response = await route.fetch(); await gate; await route.fulfill({ response }) })
    try {
        await page.evaluate(prefix => { const link = document.createElement('a'); link.href = `${prefix}/desk/png-to-jpeg/`; link.textContent = 'PNG to JPEG'; document.body.append(link); link.click() }, prefix)
        await expect(page.locator('#head_path > a').last()).toContainText('JPEG')
        await expect(page.locator('#head_path > .crumb[aria-hidden="true"]')).toHaveText('›')
        await expect(page.locator('#head_path > a')).toHaveCount(2)
        await expect(page.locator('#head_path > a').first()).not.toHaveText('ja')
        if (!prefix) expect(await page.locator('#head_path > a').allTextContents()).toEqual(['Desktop', 'PNG to JPEG'])
    } finally { release() }
    await expect(page.locator('#head_path > a').last()).toContainText('JPEG')
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-spa'))
})

test("program references work before Start, filter examples and expose manual links in both languages", async ({ page }) => {
    for (const prefix of ["", "/ja"]) {
        await page.goto(`${prefix}/desk/html`)
        const output = page.locator('.desk_wbox').nth(1)
        await output.getByRole('tab', { name: prefix ? 'リファレンス' : 'Reference', exact: true }).click()
        const reference = output.locator('.desk_program_reference'), search = reference.locator('input[type="search"]')
        await expect(search).toBeVisible()
        await search.fill('addEventListener')
        await expect(reference.locator('details:visible')).toHaveCount(1)
        await expect(reference.locator('details:visible')).toContainText('document.querySelector')
        await expect(reference.locator('a[href="https://developer.mozilla.org/en-US/docs/Web/HTML"]')).toHaveAttribute('rel', 'noopener noreferrer')
        await search.fill('no-such-reference-topic')
        await expect(reference.getByRole('status')).toBeVisible()
        await expect(output.locator('.desk_program_run')).toHaveCount(0)
    }
})

test("HTML setup keeps its deadline until stylesheet initialization completes", async ({ page }) => {
    await page.addInitScript(() => {
        if (window !== parent) CSSStyleSheet.prototype.replace = () => new Promise<CSSStyleSheet>(() => {})
    })
    await page.goto('/desk/html')
    const source = page.locator('.desk_wbox').first(), output = page.locator('.desk_wbox').nth(1)
    await source.locator('textarea.desk_wbox_body_text_input').fill('<style>h1 { color: red }</style><h1>Waiting</h1>')
    await output.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(output.locator('.desk_program_run')).toHaveAttribute('data-phase', 'setup')
    await expect(output.getByRole('textbox', { name: 'JavaScript expression or command' })).toBeDisabled()
    await expect(output.locator('.desk_program_run')).toHaveAttribute('data-phase', 'error', { timeout: 12000 })
    await expect(output.getByRole('log')).toContainText('did not initialize')
    await expect(page.locator('.desk_program_frame_host')).toHaveCount(0)
})

test("Stop cancels a preparing HTML run and a new Start gets a clean execution", async ({ page }) => {
    await page.addInitScript(() => {
        let unlock!: () => void
        const gate = new Promise<void>(resolve => { unlock = resolve }), native_fetch = window.fetch.bind(window)
        const state = { requested: false, released: false, signal: undefined as AbortSignal | null | undefined, release() { state.released = true; unlock() } }
        ;(window as any).program_setup_test = state
        window.fetch = (input, options) => {
            if (!state.released && new URL(input instanceof Request ? input.url : String(input), location.href).pathname === '/assets/program-frame.json') {
                state.requested = true; state.signal = options?.signal
                return gate.then(() => native_fetch(input, options))
            }
            return native_fetch(input, options)
        }
    })
    await page.goto('/desk/html')
    const output = page.locator('.desk_wbox').nth(1)
    await output.getByRole('button', { name: 'Start', exact: true }).click()
    await page.waitForFunction(() => (window as any).program_setup_test.requested)
    await expect(output.locator('.desk_program_run')).toHaveAttribute('data-phase', 'setup')
    const loading = output.locator('.desk_program_loading'), spinner = loading.locator('span')
    const centered = await spinner.evaluate(node => { const glyph = node.getBoundingClientRect(), box = node.parentElement!.getBoundingClientRect(); return Math.abs(glyph.x + glyph.width / 2 - box.x - box.width / 2) < 1 && Math.abs(glyph.y + glyph.height / 2 - box.y - box.height / 2) < 1 })
    expect(centered).toBe(true)
    await expect(loading).toHaveCSS('animation-name', 'none')
    await expect(spinner).toHaveCSS('animation-name', 'program_loading')
    await output.getByRole('button', { name: 'Stop', exact: true }).click()
    expect(await page.evaluate(() => (window as any).program_setup_test.signal.aborted)).toBe(true)
    await page.evaluate(() => (window as any).program_setup_test.release())
    await expect(output.locator('.desk_program_run')).toHaveAttribute('data-phase', 'stopped')
    await expect(page.locator('.desk_program_frame_host')).toHaveCount(0)
    await output.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText('Hello, world!')
    await expect(output.locator('.desk_program_run')).toHaveCount(2)
    await expect(output.locator('.desk_program_run').first()).toHaveAttribute('data-phase', 'stopped')
    await expect(page.locator('.desk_program_frame_host')).toHaveCount(1)
})

test("Python route uses temporary code and reruns saved source with real CPython", async ({ page }) => {
    test.setTimeout(180000)
    await page.goto("/desk/python")
    const parent = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await expect(parent.locator(".desk_wbox_head_path")).toHaveValue("file:///tmp/code.py")
    await expect(output.getByRole("button", { name: "Start", exact: true })).toBeVisible()
    await expect(output.getByRole("button", { name: "Restart after saving codebase files", exact: true })).toHaveAttribute("aria-pressed", "false")
    await output.getByRole("button", { name: "Start", exact: true }).click()
    await expect(output.getByRole("log")).toContainText("Hello, world!", { timeout: 120000 })
    await output.getByRole("button", { name: "Restart after saving codebase files", exact: true }).click()
    await parent.locator("textarea.desk_wbox_body_text_input").fill('import sys\nprint("CPYTHON", sys.version_info.major, sum(i*i for i in range(10)))\n')
    await parent.locator('.desk_wbox_head_save').click()
    await expect(output.locator('.desk_program_run[open]').getByRole("log")).toContainText("CPYTHON 3 285", { timeout: 60000 })
    await expect(output.locator('.desk_program_run')).toHaveCount(2)
    await expect(output.locator('.desk_program_run[open]')).toHaveCount(1)
    expect(await page.evaluate(async () => { try { await (await navigator.storage.getDirectory()).getFileHandle("code.py"); return true } catch { return false } })).toBe(false)
    await parent.locator("textarea.desk_wbox_body_text_input").fill('name = input("Name: ")\nprint("INPUT", name)\n')
    const current = output.locator('.desk_program_run[open]')
    await parent.locator('.desk_wbox_head_save').click()
    await expect(current.getByRole("log")).toContainText("Name:", { timeout: 60000 })
    await current.locator('.xterm-helper-textarea').pressSequentially("Ada")
    await current.locator('.xterm-helper-textarea').press("Enter")
    await expect(current.getByRole("log")).toContainText("INPUT Ada", { timeout: 30000 })
    await expect(output.getByRole("textbox", { name: "JavaScript expression or command" })).toBeHidden()
    await parent.locator('textarea.desk_wbox_body_text_input').fill('print("SAVED_SOURCE")\n')
    await parent.locator('.desk_wbox_head_save').click()
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText('SAVED_SOURCE', { timeout: 60000 })
    const auto = output.getByRole('button', { name: 'Restart after saving codebase files', exact: true })
    await auto.click(); await parent.locator('.desk_wbox_head_save').click(); await auto.click()
    await page.keyboard.press('Control+Enter')
    const terminal = page.locator('.desk_wbox').last()
    await terminal.getByRole('button', { name: 'Open terminal', exact: true }).click()
    await expect(terminal.locator('.xterm-rows')).toContainText('user@jasouza:', { timeout: 30000 })
    await terminal.locator('.xterm-helper-textarea').pressSequentially('printf \'print("FS_SOURCE")\\n\' > /tmp/code.py')
    await terminal.locator('.xterm-helper-textarea').press('Enter')
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText('FS_SOURCE', { timeout: 60000 })
})

test("C route compiles real C and shows its output", async ({ page }) => {
    test.setTimeout(180000)
    await page.goto("/desk/c")
    const output = page.locator(".desk_wbox").nth(1)
    await output.getByRole("button", { name: "Start", exact: true }).click()
    await expect(output.getByRole("log")).toContainText("Hello, world!", { timeout: 120000 })
    await output.getByRole("button", { name: "Restart after saving codebase files", exact: true }).click()
    await page.locator(".desk_wbox").first().locator("textarea.desk_wbox_body_text_input").fill('#include <stdio.h>\nint main(void) { int sum=0; for(int i=0;i<10;i++) sum+=i*i; printf("CLANG %d\\n",sum); return 0; }\n')
    await page.locator('.desk_wbox').first().locator('.desk_wbox_head_save').click()
    await expect(output.locator('.desk_program_run[open]').getByRole("log")).toContainText("CLANG 285", { timeout: 120000 })
})

test("development Save uses the restored computer", async ({ page }) => {
    test.setTimeout(180000)
    await page.goto("/desk")
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    page.once("dialog", dialog => dialog.accept("Development computer"))
    await page.locator('[data-options-for="desk:computes"]').getByRole("button", { name: "Compute", exact: true }).click()
    await expect(page.locator(".desk")).not.toHaveAttribute("data-compute", "vfs")
    const selected = await page.locator(".desk").getAttribute("data-compute")
    await page.goto("/desk/python")
    await expect(page.locator(".desk")).toHaveAttribute("data-compute", selected!)
    await expect(page.locator(".desk_wbox").first().locator(".desk_wbox_head_path")).toHaveValue("file:///tmp/code.py")
    await page.locator(".desk_wbox").nth(1).getByRole("button", { name: "Start", exact: true }).click()
    await expect(page.locator(".desk_wbox").nth(1).getByRole("log")).toContainText("Hello, world!", { timeout: 120000 })
    await page.goto("/desk/development")
    await expect(page.locator(".desk")).toHaveAttribute("data-compute", selected!)
    const codebase = page.locator('.desk_wbox').first(), output = page.locator('.desk_wbox').nth(1)
    await expect(output.locator('.desk_program_run')).toHaveCount(0)
    await codebase.locator('input[type="file"]:not([webkitdirectory])').setInputFiles({ name: 'main.py', mimeType: 'text/x-python', buffer: Buffer.from('print("initial")') })
    await codebase.getByRole('button', { name: 'main.py', exact: true }).click()
    await codebase.locator('textarea.desk_wbox_body_text_input').fill('import os\nprint("SELECTED", os.environ["JAZU_COMPUTE"])\n')
    await codebase.locator('.desk_wbox_head_save').click()
    await expect(output.locator('.desk_program_run[open]').getByRole('log')).toContainText(`SELECTED ${selected}`, { timeout: 60000 })
})


for (const disposition of ["replace-resolve", "replace-reject", "replace-browser", "current-reject", "retained-target", "deleted-target"] as const) {
    test(`collection uploads recover from ${disposition} without publishing obsolete files or errors`, async ({ page }) => {
        await page.goto("/desk/png-to-jpeg")
        const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
        const folder_target = disposition === "retained-target" || disposition === "deleted-target"
        if (folder_target) {
            await input.locator(".desk_folder_grid").dispatchEvent("contextmenu", { clientX: 200, clientY: 300 })
            await page.getByRole("menuitem", { name: "New folder", exact: true }).click()
            const dialog = page.getByRole("dialog", { name: "New folder", exact: true })
            await dialog.getByRole("textbox").fill("images"); await dialog.getByRole("button", { name: "OK", exact: true }).click()
            await input.getByRole("button", { name: "images", exact: true }).click()
        }
        const png = await page.evaluate(() => {
            const canvas = document.createElement("canvas"); canvas.width = 20; canvas.height = 10
            return canvas.toDataURL().split(",")[1]
        })
        await page.evaluate(failure => {
            const slice = File.prototype.slice
            let held = false
            File.prototype.slice = function(start, end, type) {
                const piece = slice.call(this, start, end, type)
                if (this.name === "stale.png" && !held) {
                    held = true
                    const read = piece.arrayBuffer.bind(piece)
                    piece.arrayBuffer = () => new Promise<ArrayBuffer>((resolve, reject) => {
                        ;(window as any).finish_upload_read = () => failure ? reject(new Error("Upload read failed")) : read().then(resolve, reject)
                    })
                }
                return piece
            }
        }, disposition === "replace-reject" || disposition === "replace-browser" || disposition === "current-reject")
        const file = { name: "stale.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") }
        await input.locator('input[type="file"]').setInputFiles(file)
        await expect.poll(() => page.evaluate(() => typeof (window as any).finish_upload_read)).toBe("function")
        if (folder_target) {
            await input.locator('[data-navigation="previous"]').click()
            const folder = input.getByRole("button", { name: "images", exact: true })
            await folder.click({ button: "right" })
            if (disposition === "deleted-target") {
                await page.getByRole("menuitem", { name: "Delete", exact: true }).click()
                await page.getByRole("dialog", { name: "Delete", exact: true }).getByRole("button", { name: "Delete", exact: true }).click()
                await page.evaluate(() => { (window as any).finish_upload_read() })
                await expect(input.locator(".desk_collection_errors")).toContainText("images")
                await expect(input.locator(".desk_folder_tile")).toHaveCount(0)
                return
            }
            await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
            const rename = page.getByRole("dialog", { name: "Rename", exact: true })
            await rename.getByRole("textbox").fill("renamed"); await rename.getByRole("button", { name: "OK", exact: true }).click()
            await page.keyboard.press("Control+Enter")
            const other = page.locator(".desk_wbox").last()
            await expect(other).toHaveClass(/is_focus/)
            await page.evaluate(async () => {
                await (window as any).finish_upload_read()
                for (let frame = 0; frame < 4; frame++) await new Promise<void>(done => requestAnimationFrame(() => done()))
            })
            await expect(other).toHaveClass(/is_focus/)
            await page.locator('#head_tabs [data-desk-tab]').first().click()
            await expect(input.getByRole("button", { name: "stale.png", exact: true })).toHaveCount(0)
            await input.getByRole("button", { name: "renamed", exact: true }).click()
            await expect(input.getByRole("button", { name: "stale.png", exact: true })).toBeVisible()
            return
        }
        if (disposition.startsWith("replace")) {
            // Leave files:// navigation first: an empty collection address only
            // browses its root, while clearing a non-collection source replaces it.
            const address = input.locator(".desk_wbox_head_path")
            await address.fill(disposition === "replace-browser" ? "browser:///" : "file:///etc/hostname"); await address.press("Enter")
            await expect(input.locator(".desk_wbox_head_mime > summary")).toHaveText(disposition === "replace-browser" ? "application/auto-site" : "text/plain")
            await address.fill(""); await address.press("Enter")
            await expect(input.locator(".desk_wbox_body_collection")).toBeVisible()
        } else {
            await page.evaluate(() => { (window as any).finish_upload_read() })
            await expect(input.locator(".desk_collection_errors")).toContainText("Upload read failed")
        }
        await input.locator('input[type="file"]').setInputFiles({ ...file, name: "fresh.png" })
        // Replacement must not wait for the old read, and a current failure must not poison the queue.
        await expect(input.getByRole("button", { name: "fresh.png", exact: true })).toBeVisible()
        await expect(output.getByRole("button", { name: "fresh.jpg", exact: true })).toBeEnabled()
        if (disposition.startsWith("replace")) {
            await page.evaluate(async () => {
                await (window as any).finish_upload_read()
                for (let frame = 0; frame < 4; frame++) await new Promise<void>(done => requestAnimationFrame(() => done()))
            })
        }
        await expect(input.locator(".desk_folder_tile")).toHaveCount(1)
        await expect(input.getByRole("button", { name: "stale.png", exact: true })).toHaveCount(0)
        await expect(input.locator(".desk_collection_errors")).toBeHidden()
    })
}

test("a delayed native drop cannot attach its files after the window source is cleared", async ({ page }) => {
    await page.goto("/desk/png-to-jpeg")
    const input = page.locator(".desk_wbox").first()
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); return canvas.toDataURL().split(",")[1] })
    const data = await page.evaluateHandle(png => {
        ;(DataTransferItem.prototype as any).getAsFileSystemHandle = function(this: DataTransferItem) {
            const file = this.getAsFile()!
            return new Promise(resolve => { (window as any).finish_import_capture = () => resolve({ kind: "file", name: file.name, getFile: async () => file }) })
        }
        const data = new DataTransfer(), bytes = Uint8Array.from(atob(png), character => character.charCodeAt(0))
        data.items.add(new File([bytes], "stale.png", { type: "image/png" })); return data
    }, png)
    await input.dispatchEvent("drop", { dataTransfer: data })
    await expect.poll(() => page.evaluate(() => typeof (window as any).finish_import_capture)).toBe("function")
    const address = input.locator(".desk_wbox_head_path")
    await address.fill("file:///etc/hostname"); await address.press("Enter")
    await expect(input.locator(".desk_wbox_head_mime > summary")).toHaveText("text/plain")
    await address.fill(""); await address.press("Enter")
    await expect(input.locator(".desk_wbox_body_collection")).toBeVisible()
    await input.locator('input[type="file"]').setInputFiles({ name: "fresh.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") })
    await expect(input.getByRole("button", { name: "fresh.png", exact: true })).toBeVisible()
    await page.evaluate(async () => {
        ;(window as any).finish_import_capture()
        for (let frame = 0; frame < 4; frame++) await new Promise<void>(done => requestAnimationFrame(() => done()))
    })
    await expect(input.locator(".desk_folder_tile")).toHaveCount(1)
    await expect(input.getByRole("button", { name: "stale.png", exact: true })).toHaveCount(0)
    await data.dispose()
})

test("folder conversions keep batches together and preview inputs and outputs with Back", async ({ page }) => {
    await page.goto("/desk/png-to-jpg")
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await expect(input.locator(".desk_wbox_body_collection")).toBeVisible()
    await expect(input.locator(".desk_wbox_body_empty_folder, .desk_wbox_body_empty_terminal")).toHaveCount(0)
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 20; canvas.height = 10; return canvas.toDataURL().split(",")[1] })
    const files = ["first.png", "second.png"].map(name => ({ name, mimeType: "image/png", buffer: Buffer.from(png, "base64") }))
    await input.locator('input[type="file"]').setInputFiles(files)
    await expect(page.locator(".desk_wbox")).toHaveCount(2)
    await expect(input.locator(".desk_folder_tile")).toHaveCount(2)
    await expect(output.getByRole("button", { name: "second.jpg", exact: true })).toBeEnabled()
    await input.getByRole("button", { name: "second.png", exact: true }).click()
    await expect(input.locator(".desk_wbox_body_media_image")).toBeVisible()
    await input.locator('[data-navigation="previous"]').click()
    await expect(input.locator(".desk_folder_tile")).toHaveCount(2)
    await output.getByRole("button", { name: "second.jpg", exact: true }).click()
    await expect(output.locator(".desk_wbox_body_media_image")).toBeVisible()
    await expect(output.locator(".desk_wbox_head_mime > summary")).toHaveText("image/jpeg")
    await output.locator('[data-navigation="previous"]').click()
    await expect(output.locator(".desk_folder_tile")).toHaveCount(2)
    await input.locator('input[type="file"]').setInputFiles({ ...files[0], name: "third.png" })
    await expect(input.locator(".desk_folder_tile")).toHaveCount(3)
    await expect(output.getByRole("button", { name: "third.jpg", exact: true })).toBeEnabled()
    // Native drops use the same collection path and retain every earlier upload.
    await input.dispatchEvent("drop", { dataTransfer: await page.evaluateHandle(png => {
        const data = new DataTransfer(), bytes = Uint8Array.from(atob(png), character => character.charCodeAt(0))
        data.items.add(new File([bytes], "dropped.png", { type: "image/png" }))
        return data
    }, png) })
    await expect(input.locator(".desk_folder_tile")).toHaveCount(4)
    await expect(output.getByRole("button", { name: "dropped.jpg", exact: true })).toBeEnabled()
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:windows"] > summary').click()
    const windows = page.locator('[data-options-for="desk:windows"]')
    const source_id = await page.locator(".desk_window_entry").first().getAttribute("data-window-id")
    await windows.getByRole("button", { name: "Desktop", exact: true }).click()
    const rename = page.getByRole("textbox", { name: "Rename desktop", exact: true })
    await rename.fill("Batch conversion"); await rename.press("Enter")
    await expect(windows.getByRole("status")).toHaveText("Saved desktop: Batch conversion")
    const group = page.locator(".desktop_group")
    await group.locator(":scope > details > summary").dispatchEvent("drop", { dataTransfer: await page.evaluateHandle(id => {
        const data = new DataTransfer(); data.setData("application/x-jazu-window", id!); return data
    }, source_id) })
    await expect(group.locator(".desk_window_entry")).toHaveCount(2)
    await page.reload()
    await expect(input.locator(".desk_folder_tile")).toHaveCount(4)
    await expect(output.getByRole("button", { name: "dropped.jpg", exact: true })).toBeEnabled()
})

test("PNG to PDF combines images in natural name order and regenerates after adding inputs", async ({ page }) => {
    await page.goto("/desk/png-to-pdf")
    const images = await page.evaluate(() => [30, 10, 20].map(width => { const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = 8; return canvas.toDataURL().split(",")[1] }))
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles(["page10.png", "page1.png", "page2.png"].map((name, index) => ({ name, mimeType: "image/png", buffer: Buffer.from(images[index], "base64") })))
    await expect(output.getByRole("button", { name: "images.pdf", exact: true })).toBeEnabled()
    await expect(output.locator(".desk_folder_tile")).toHaveCount(1)
    await expect(output.getByRole("status")).toContainText("KB input")
    await output.getByRole("button", { name: "images.pdf", exact: true }).click()
    await expect(output.locator('[data-pdf-ready="true"]')).toBeVisible()
    const pending = page.waitForEvent("download")
    await output.getByRole("link", { name: "Download PDF", exact: true }).click()
    const pdf = await PDFDocument.load(await readFile((await (await pending).path())!))
    expect(pdf.getPages().map(page => page.getWidth())).toEqual([7.5, 15, 22.5])
    await output.locator('[data-navigation="previous"]').click()
    await expect(output.locator(".desk_folder_tile")).toHaveCount(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "page3.png", mimeType: "image/png", buffer: Buffer.from(images[0], "base64") })
    await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "output")
    const download = page.waitForEvent("download"); await output.locator(".desk_collection_download").click()
    const updated = await PDFDocument.load(await readFile((await (await download).path())!))
    expect(updated.getPages().map(page => page.getWidth())).toEqual([7.5, 15, 22.5, 22.5])
})

test("folder JPEG options expose compression before upload and apply to every output", async ({ page }) => {
    await page.goto("/desk/png-to-jpeg")
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await output.locator(".desk_wbox_head_icon").click()
    await page.locator("#head_menu > summary").click()
    const menu = page.locator(".desk_conversion_menu")
    if (!await menu.isVisible()) await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    await menu.getByText("Compression", { exact: true }).click()
    await expect(menu.locator('[name="image_quality"]')).toBeVisible()
    await menu.locator('[name="image_quality"]').fill("0.3")
    await menu.locator('[name="image_width"]').fill("40")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await page.locator("#head_menu > summary").click()
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 20; canvas.height = 10; return canvas.toDataURL().split(",")[1] })
    await input.locator('input[type="file"]').setInputFiles(["one.png", "two.png"].map(name => ({ name, mimeType: "image/png", buffer: Buffer.from(png, "base64") })))
    for (const name of ["one.jpg", "two.jpg"]) {
        await output.getByRole("button", { name, exact: true }).click()
        await expect.poll(() => output.locator("img").evaluate(async image => { await (image as HTMLImageElement).decode(); return [(image as HTMLImageElement).naturalWidth, (image as HTMLImageElement).naturalHeight] })).toEqual([40, 20])
        await output.locator('[data-navigation="previous"]').click()
    }
})

test("conversion folders report rejected files while retaining supported uploads", async ({ page }) => {
    await page.goto("/desk/png-to-jpeg")
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = 10; return canvas.toDataURL().split(",")[1] })
    await input.locator('input[type="file"]').setInputFiles([{ name: "valid.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") }, { name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("unsupported") }])
    await expect(input.getByRole("alert")).toContainText("Unsupported files (1): note.txt")
    await expect(output.getByRole("button", { name: "valid.jpg", exact: true })).toBeVisible()
    await expect(input.getByRole("button", { name: "valid.png", exact: true })).toBeVisible()
    await input.locator('input[type="file"]').setInputFiles({ name: "another.txt", mimeType: "text/plain", buffer: Buffer.from("unsupported") })
    await expect(input.getByRole("alert")).toContainText("another.txt")
    await expect(output.getByRole("button", { name: "valid.jpg", exact: true })).toBeVisible()
})

test("Image to PDF accepts mixed formats, applies paper and compression options, and stays local", async ({ page }) => {
    const uploads: string[] = []
    page.on("request", request => { if (["POST", "PUT", "PATCH"].includes(request.method())) uploads.push(request.url()) })
    await page.goto("/desk/image-to-pdf")
    const images = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = 600; canvas.height = 400
        const context = canvas.getContext("2d")!, data = context.createImageData(600, 400)
        let seed = 1
        for (let i = 0; i < data.data.length; i += 4) { seed = (seed * 1664525 + 1013904223) >>> 0; data.data[i] = seed & 255; data.data[i + 1] = (seed >>> 8) & 255; data.data[i + 2] = (seed >>> 16) & 255; data.data[i + 3] = 255 }
        context.putImageData(data, 0, 0)
        return [canvas.toDataURL("image/png"), canvas.toDataURL("image/jpeg")].map(url => url.split(",")[1])
    })
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles(images.map((data, i) => ({ name: `image${i}.${i ? "jpg" : "png"}`, mimeType: i ? "image/jpeg" : "image/png", buffer: Buffer.from(data, "base64") })))
    await expect(output.getByRole("button", { name: "images.pdf", exact: true })).toBeEnabled()
    const download = async () => { const pending = page.waitForEvent("download"); await output.locator(".desk_collection_download").click(); return readFile((await (await pending).path())!) }
    const original = await download()
    await output.locator(".desk_wbox_head_icon").click()
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    const menu = page.locator(".desk_conversion_menu")
    await menu.getByText("Compression", { exact: true }).click()
    await menu.locator('[name="image_quality"]').fill("0.25")
    await menu.getByText("Settings", { exact: true }).click()
    await menu.getByLabel("Paper size", { exact: true }).selectOption("a4")
    await menu.getByLabel("Page margin (mm)", { exact: true }).fill("10")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await page.locator("#head_menu > summary").click()
    await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "output")
    const compressed = await download(), pdf = await PDFDocument.load(compressed)
    expect(pdf.getPageCount()).toBe(2)
    expect(pdf.getPages().every(page => Math.abs(page.getWidth() - 595.28) < .01 && Math.abs(page.getHeight() - 841.89) < .01)).toBe(true)
    expect(compressed.length).toBeLessThan(original.length * .7)
    expect(uploads.filter(url => !url.includes("/api/_/session"))).toEqual([])
    await output.getByRole("button", { name: "images.pdf", exact: true }).click()
    await expect(output.locator('[data-pdf-ready="true"]')).toBeVisible()
    await page.screenshot({ path: ".cache/image-to-pdf-public.png" })
})

test("Image to PDF automatically keeps flat graphics smaller than forced JPEG and offers lossless PNG", async ({ page }) => {
    await page.goto("/desk/image-to-pdf")
    const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = 800; canvas.height = 1000
        const context = canvas.getContext("2d")!; context.fillStyle = "white"; context.fillRect(0, 0, 800, 1000); context.fillStyle = "black"
        for (let y = 21; y < 980; y += 23) context.fillRect(23, y, 700, 2)
        return canvas.toDataURL().split(",")[1]
    })
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "lines.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") })
    const download = async () => {
        await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "output")
        const pending = page.waitForEvent("download"); await output.locator(".desk_collection_download").click(); return readFile((await (await pending).path())!)
    }
    const automatic = await download()
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    const menu = page.locator(".desk_conversion_menu")
    await menu.getByText("Compression", { exact: true }).click()
    await menu.getByLabel("Image compression", { exact: true }).selectOption("jpeg")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await page.locator("#head_menu > summary").click()
    const jpeg = await download()
    expect(automatic.length).toBeLessThan(jpeg.length)
    await page.locator("#head_menu > summary").click()
    await menu.getByText("Compression", { exact: true }).click()
    await menu.getByLabel("Image compression", { exact: true }).selectOption("png")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await page.locator("#head_menu > summary").click()
    const lossless = await download()
    expect(lossless.length).toBeLessThan(jpeg.length)
    expect((await PDFDocument.load(lossless)).getPageCount()).toBe(1)
    console.log(`Flat-image PDF: automatic ${automatic.length} bytes, JPEG ${jpeg.length} bytes, PNG ${lossless.length} bytes`)
})

for (const format of ["jpeg", "png", "webp"]) test(`PDF to ${format} exports all pages and applies page order and resolution`, async ({ page }) => {
    await page.goto(`/desk/pdf-to-${format}`)
    const pdf = await PDFDocument.create()
    pdf.addPage([100, 200]).drawRectangle({ x: 0, y: 0, width: 100, height: 200, color: rgb(1, 0, 0) })
    pdf.addPage([300, 100]).drawRectangle({ x: 0, y: 0, width: 300, height: 100, color: rgb(0, 0, 1) })
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1), extension = format === "jpeg" ? "jpg" : format
    await input.locator('input[type="file"]').setInputFiles({ name: "document.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) })
    await expect(output.getByRole("button", { name: `document-page-2.${extension}`, exact: true })).toBeVisible()
    await output.getByRole("button", { name: `document-page-1.${extension}`, exact: true }).click()
    const dimensions = () => output.locator("img").evaluate(async node => { const image = node as HTMLImageElement; await image.decode(); return [image.naturalWidth, image.naturalHeight] })
    await expect.poll(dimensions).toEqual([200, 400])
    const pixel = () => output.locator("img").evaluate(async node => { const image = node as HTMLImageElement; await image.decode(); const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1; const context = canvas.getContext("2d")!; context.drawImage(image, 0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data] })
    expect((await pixel())[0]).toBeGreaterThan(220)
    await output.locator('[data-navigation="previous"]').click()
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    const menu = page.locator(".desk_conversion_menu")
    await menu.locator('[name="pdf_pages"]').fill("2,1")
    await menu.getByText("Settings", { exact: true }).click()
    await menu.getByLabel("Resolution (DPI)", { exact: true }).fill("72")
    if (format !== "png") {
        await menu.getByText("Compression", { exact: true }).click()
        await menu.locator('[name="image_quality"]').fill("0.3")
    } else await expect(menu.locator('[name="image_quality"]')).toHaveCount(0)
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await page.locator("#head_menu > summary").click()
    await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "output")
    await output.getByRole("button", { name: `document-page-1.${extension}`, exact: true }).click()
    await expect.poll(dimensions).toEqual([300, 100])
    const reordered = await pixel(); expect(reordered[2]).toBeGreaterThan(220); expect(reordered[0]).toBeLessThan(30)
    await output.locator('[data-navigation="previous"]').click()
    const pending = page.waitForEvent("download"); await output.getByRole("button", { name: "Download ZIP", exact: true }).click()
    const bytes = await readFile((await (await pending).path())!), names: string[] = []
    for (let offset = 0; bytes.readUInt32LE(offset) === 0x04034b50;) {
        const size = bytes.readUInt32LE(offset + 18), length = bytes.readUInt16LE(offset + 26), extra = bytes.readUInt16LE(offset + 28)
        const name = bytes.subarray(offset + 30, offset + 30 + length).toString(), start = offset + 30 + length + extra, image = bytes.subarray(start, start + size)
        if (format === "jpeg") expect([...image.subarray(0, 2)]).toEqual([255, 216])
        else if (format === "png") expect(image.subarray(1, 4).toString()).toBe("PNG")
        else expect(image.subarray(8, 12).toString()).toBe("WEBP")
        names.push(name); offset = start + size
    }
    expect(names).toEqual([`document-page-1.${extension}`, `document-page-2.${extension}`])
    await page.screenshot({ path: `.cache/pdf-to-${format}-public.png` })
})

test("PDF image exports clear stale downloads on allocation errors and recover with a lower DPI", async ({ page }) => {
    await page.goto("/desk/pdf-to-jpeg")
    const pdf = await PDFDocument.create(); pdf.addPage([1000, 1000])
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "large.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) })
    await expect(output.getByRole("button", { name: "large-page-1.jpg", exact: true })).toBeVisible()
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    const menu = page.locator(".desk_conversion_menu")
    await menu.getByText("Settings", { exact: true }).click()
    await menu.getByLabel("Resolution (DPI)", { exact: true }).fill("600")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "error")
    await expect(output.getByRole("alert")).toContainText("40 megapixels")
    await expect(output.locator(".desk_collection_downloads")).toBeHidden()
    await expect(output.locator(".desk_folder_tile")).toHaveCount(0)
    await menu.getByText("Settings", { exact: true }).click()
    await menu.getByLabel("Resolution (DPI)", { exact: true }).fill("72")
    await menu.getByRole("button", { name: "Apply conversion", exact: true }).click()
    await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "output")
    await expect(output.getByRole("button", { name: "large-page-1.jpg", exact: true })).toBeVisible()
})

test("ordinary empty windows offer folder, terminal and one upload area", async ({ page }) => {
    await page.addInitScript(() => {
        ;(window as any).showDirectoryPicker = async () => {
            const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("ordinary-picker", { create: true })
            await root.getFileHandle("mounted.txt", { create: true })
            return root
        }
    })
    await page.goto("/desk")
    await expect(page.locator(".desk")).toHaveAttribute("data-map-ready", "")
    await page.locator("#head_tabs > a[data-desk-tab]").first().click()
    const pane = page.locator(".desk_wbox").first()
    await expect(pane.getByRole("button", { name: "Open folder", exact: true })).toBeVisible()
    await expect(pane.getByRole("button", { name: "Open terminal", exact: true })).toBeVisible()
    await expect(pane.getByRole("button", { name: "Upload", exact: true })).toHaveCount(0)
    await expect(pane.locator('input[type="file"]')).toHaveCount(1)
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    await page.locator('[data-options-for="desk:computes"]').getByRole("button", { name: "Filesystem", exact: true }).click()
    await page.locator(".desk_item_rename").press("Enter")
    const filesystem = page.locator('.desk_computes_menu [data-compute-id]:not([data-compute-id="vfs"])')
    await filesystem.getByRole("button", { name: "Connect to folder", exact: true }).click()
    await expect(filesystem.getByRole("button", { name: "Disconnect", exact: true })).toBeVisible()
    await filesystem.locator(":scope > details > summary").press("Enter")
    await expect(page.locator(".desk")).toHaveAttribute("data-compute", (await filesystem.getAttribute("data-compute-id"))!)
    await expect(pane.getByRole("button", { name: "Open terminal", exact: true })).toHaveCount(0)
    await page.locator("#head_menu > summary").click()
    await pane.getByRole("button", { name: "Open folder", exact: true }).click()
    await expect(pane.getByRole("button", { name: "mounted.txt", exact: true })).toBeVisible()
})

for (const plain of [0, 1]) test(`folder view is independent when window ${plain + 1} uses an ordinary viewer`, async ({ page }) => {
    await page.route(/\/desk\/png-to-jpg(?:\/(?:index\.(?:html|json))?)?$/, async route => {
        const response = await route.fetch()
        if (response.headers()["content-type"]?.includes("json")) {
            const json = await response.json(); let index = 0
            const visit = (value: any): void => {
                if (!value || typeof value !== "object") return
                if (typeof value.class === "string" && value.class.split(/\s+/).includes("desk_wbox") && index++ === plain) delete value["data-folder-view"]
                for (const child of Object.values(value)) visit(child)
            }
            visit(json); await route.fulfill({ response, json })
        } else {
            const { document } = parseHTML(await response.text())
            document.querySelectorAll(".desk_wbox")[plain].removeAttribute("data-folder-view")
            await route.fulfill({ response, body: document.toString() })
        }
    })
    await page.goto("/desk/png-to-jpg")
    const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 10; canvas.height = 10; return canvas.toDataURL().split(",")[1] })
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await input.locator('input[type="file"]').setInputFiles({ name: "one.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") })
    if (plain === 0) {
        await expect(input.locator(".desk_wbox_body_media_image")).toBeVisible()
        await expect(output.getByRole("button", { name: "one.jpg", exact: true })).toBeEnabled()
    } else {
        await expect(input.locator(".desk_folder_tile")).toHaveCount(1)
        await expect(output.locator(".desk_wbox_body_media_image")).toBeVisible()
    }
})
