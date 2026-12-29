import { createHash } from "node:crypto"
import { readFile, writeFile } from "node:fs/promises"
import { test, expect, type Page, type Locator } from "./desk_fixture.ts"
import type { Download } from "@playwright/test"

async function png(page: Page): Promise<Buffer> {
    return Buffer.from(await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 16; canvas.height = 10; return canvas.toDataURL().split(",")[1] }), "base64")
}
async function upload(page: Page, names = ["one.png", "two.png"]) {
    const buffer = await png(page)
    await page.locator('.desk_wbox input[type="file"]').first().setInputFiles(names.map(name => ({ name, mimeType: "image/png", buffer })))
}
async function context(tile: Locator, page: Page, action: string) {
    await tile.click({ button: "right" })
    await page.getByRole("menuitem", { name: action, exact: true }).click()
}
async function rename(tile: Locator, page: Page, name: string) {
    await context(tile, page, "Rename")
    const dialog = page.getByRole("dialog", { name: "Rename", exact: true })
    await dialog.getByRole("textbox").fill(name); await dialog.getByRole("button", { name: "OK", exact: true }).click()
}
async function save_desktop(page: Page) {
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:windows"] > summary').click()
    const options = page.locator('[data-options-for="desk:windows"]'), id = await page.locator(".desk_window_entry").first().getAttribute("data-window-id")
    await options.getByRole("button", { name: "Desktop", exact: true }).click()
    const name = page.getByRole("textbox", { name: "Rename desktop" }); await name.fill("Folder actions"); await name.press("Enter")
    await expect(options.getByRole("status")).toHaveText("Saved desktop: Folder actions")
    const group = page.locator(".desktop_group")
    await group.locator(":scope > details > summary").dispatchEvent("drop", { dataTransfer: await page.evaluateHandle(id => { const data = new DataTransfer(); data.setData("application/x-jazu-window", id!); return data }, id) })
    await expect(group.locator(".desk_window_entry")).toHaveCount(2)
}

test("folder backgrounds distinguish upload, empty, processing and ready output", async ({ page }) => {
    const script = 'export async function convert({file,to}) { await new Promise(resolve => (globalThis.collectionGates ??= []).push(resolve)); return new Blob([await file.arrayBuffer()],{type:to}) }'
    const hash = createHash("sha256").update(script).digest("hex"), path = `/assets/plugins/${hash}.js`
    await page.route(`**${path}`, route => route.fulfill({ body: script, contentType: "text/javascript" }))
    await page.route("**/assets/plugins.json", async route => {
        const response = await route.fetch()
        await route.fulfill({ json: [...await response.json(), { id: "collection-gate", from: "image/png", to: "application/x-gated", script: path, script_sha256: hash, script_exports: ["convert"] }] })
    })
    await page.goto("/desk/png-to-jpg")
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await output.locator(".desk_wbox_head_icon").click()
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    await expect(page.locator('.desk_conversion_menu [name="mime"] option[value="application/x-gated"]')).toHaveCount(1)
    await page.locator('.desk_conversion_menu [name="mime"]').selectOption("application/x-gated")
    await page.locator("#head_menu > summary").click()
    const source = input.locator(".desk_wbox_body_collection"), result = output.locator(".desk_wbox_body_collection")
    const icons = await page.locator("#desk_data").evaluate(node => JSON.parse(node.textContent!).icons)
    expect(icons.folder_open).toBeTruthy(); expect(icons.file_archive).toBeTruthy()
    await expect(source).toHaveAttribute("data-collection-state", "upload")
    await expect(input.locator(".desk_collection_upload .desk_collection_icon")).toHaveCount(1)
    await expect(input.locator(".desk_collection_upload .desk_collection_icon")).toHaveText(icons.upload)
    await expect(source.locator("svg")).toHaveCount(0)
    await expect(input.locator(".desk_collection_backdrop > span:not(.desk_collection_icon)")).toHaveText("Drop a file here, or upload one")
    expect(Number(await input.locator(".desk_collection_backdrop").evaluate(node => getComputedStyle(node).opacity))).toBeLessThan(.3)
    const upload_box = (await input.locator(".desk_collection_upload").boundingBox())!, body_box = (await source.boundingBox())!
    expect(upload_box.x + upload_box.width).toBeGreaterThan(body_box.x + body_box.width - 30)
    await expect(result).toHaveAttribute("data-collection-state", "empty")
    await expect(output.locator(".desk_collection_backdrop > span:not(.desk_collection_icon)")).toHaveText("No files to convert yet")
    await expect(output.locator(".desk_collection_backdrop .desk_collection_icon")).toHaveText(icons.folder_open)
    await page.screenshot({ path: ".cache/collection-states-empty.png" })
    await upload(page)
    await expect(result).toHaveAttribute("data-collection-state", "loading")
    await expect(result).toHaveAttribute("aria-busy", "true")
    await expect(output.locator(".desk_collection_backdrop > span:not(.desk_collection_icon)")).toHaveText("Converting…")
    await expect(output.locator(".desk_collection_backdrop .desk_collection_icon")).toHaveText(icons.refresh)
    await expect(output.locator(".desk_collection_downloads")).toBeHidden()
    await page.screenshot({ path: ".cache/collection-states-loading.png" })
    for (let i = 0; i < 2; i++) {
        await expect.poll(() => page.evaluate(() => (globalThis as any).collectionGates?.length || 0)).toBe(1)
        await page.evaluate(() => (globalThis as any).collectionGates.shift()())
        if (!i) {
            await expect(output.getByRole("button", { name: "one.bin", exact: true })).toBeVisible(); await expect(result).toHaveAttribute("data-collection-state", "loading")
            await output.getByRole("button", { name: "one.bin", exact: true }).click()
            await expect(output.locator(".desk_wbox_body_collection")).toHaveCount(0)
        }
    }
    await output.locator('[data-navigation="previous"]').click()
    await expect(result).toHaveAttribute("data-collection-state", "output")
    await expect(output.locator(".desk_collection_backdrop")).toBeEmpty()
    await expect(output.locator(".desk_collection_download")).toBeVisible()
    await expect(output.getByRole("button", { name: "Download ZIP", exact: true })).toHaveCSS("opacity", "0.5")
    await expect(output.locator(".desk_collection_zip .desk_collection_icon")).toHaveText(icons.file_archive)
    await expect(result.locator("svg")).toHaveCount(0)
    await page.screenshot({ path: ".cache/collection-states-output.png" })
})

test("output file actions persist and direct and ZIP downloads contain current renamed files", async ({ page }) => {
    await page.goto("/desk/png-to-jpg"); await upload(page)
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await expect(output.getByRole("button", { name: "two.jpg", exact: true })).toBeVisible()
    await rename(output.getByRole("button", { name: "one.jpg", exact: true }), page, "renamed.jpg")
    await context(output.getByRole("button", { name: "two.jpg", exact: true }), page, "Delete")
    await page.getByRole("dialog", { name: "Delete", exact: true }).getByRole("button", { name: "Delete", exact: true }).click()
    await expect(output.locator(".desk_folder_tile")).toHaveCount(1)
    await expect(input.getByRole("button", { name: "two.png", exact: true })).toBeVisible()
    await upload(page, ["three.png"])
    await expect(output.getByRole("button", { name: "three.jpg", exact: true })).toBeVisible()
    await expect(output.getByRole("button", { name: "renamed.jpg", exact: true })).toBeVisible()
    await expect(output.getByRole("button", { name: "two.jpg", exact: true })).toHaveCount(0)
    const downloads: Download[] = [], collect = (download: Download) => downloads.push(download)
    page.on("download", collect)
    await output.locator(".desk_collection_download").click()
    await expect.poll(() => downloads.length).toBe(2); page.off("download", collect)
    expect(downloads.map(file => file.suggestedFilename()).sort()).toEqual(["renamed.jpg", "three.jpg"])
    const downloaded = new Map(await Promise.all(downloads.map(async file => [file.suggestedFilename(), await readFile((await file.path())!)] as const)))
    for (const bytes of downloaded.values()) expect([...bytes.subarray(0, 2)]).toEqual([255, 216])
    const pending = page.waitForEvent("download"); await output.getByRole("button", { name: "Download ZIP", exact: true }).click()
    const zip = await pending, bytes = await readFile((await zip.path())!)
    expect(zip.suggestedFilename()).toMatch(/\.zip$/)
    const names: string[] = []
    for (let offset = 0; bytes.readUInt32LE(offset) === 0x04034b50;) {
        const size = bytes.readUInt32LE(offset + 18), length = bytes.readUInt16LE(offset + 26), extra = bytes.readUInt16LE(offset + 28)
        const name = bytes.subarray(offset + 30, offset + 30 + length).toString(), start = offset + 30 + length + extra
        expect(bytes.subarray(start, start + size)).toEqual(downloaded.get(name)); names.push(name); offset = start + size
    }
    expect(names.sort()).toEqual(["renamed.jpg", "three.jpg"]); await writeFile(".cache/collection-browser.zip", bytes)
    await save_desktop(page); await page.reload()
    await expect(output.getByRole("button", { name: "renamed.jpg", exact: true })).toBeVisible()
    await expect(output.getByRole("button", { name: "two.jpg", exact: true })).toHaveCount(0)
    await rename(input.getByRole("button", { name: "three.png", exact: true }), page, "source.png")
    await expect(output.getByRole("button", { name: "source.jpg", exact: true })).toBeVisible()
    await input.locator(".desk_wbox_head_icon").click(); await page.keyboard.press("Control+Backspace")
    await expect(page.locator(".desk_wbox")).toHaveCount(1)
    const retained = page.locator(".desk_wbox").first()
    await expect(retained.getByRole("button", { name: "renamed.jpg", exact: true })).toBeVisible()
    await expect(retained.getByRole("button", { name: "source.jpg", exact: true })).toBeVisible()
})

test("folder mode supports folders, copy and paste, keyboard selection and deletion", async ({ page }) => {
    await page.goto("/desk/png-to-jpg"); await upload(page, ["one.png"])
    const input = page.locator(".desk_wbox").first(), body = input.locator(".desk_wbox_body_collection")
    await input.getByRole("button", { name: "one.png", exact: true }).click({ modifiers: ["Control"] }); await page.keyboard.press("Control+c")
    await input.locator(".desk_folder_grid").dispatchEvent("contextmenu", { clientX: 200, clientY: 300 })
    await page.getByRole("menuitem", { name: "New folder", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "New folder", exact: true }); await dialog.getByRole("textbox").fill("images"); await dialog.getByRole("button", { name: "OK", exact: true }).click()
    await input.getByRole("button", { name: "images", exact: true }).click(); await body.focus(); await page.keyboard.press("Control+v")
    await expect(input.getByRole("button", { name: "one.png", exact: true })).toBeVisible()
    await body.focus(); await page.keyboard.press("Control+a"); await page.keyboard.press("Delete")
    await page.getByRole("dialog", { name: "Delete", exact: true }).getByRole("button", { name: "Delete", exact: true }).click()
    await expect(input.locator(".desk_folder_tile")).toHaveCount(0)
    await input.locator('[data-navigation="previous"]').click()
    await expect(input.getByRole("button", { name: "one.png", exact: true })).toBeVisible()
    await expect(input.getByRole("button", { name: "images", exact: true })).toBeVisible()
})

test("native folder drops preserve hierarchy and empty folders in ZIP exports", async ({ page }) => {
    await page.goto("/desk/png-to-jpg")
    const data = (await png(page)).toString("base64")
    await page.locator(".desk_wbox").first().evaluate((box, data) => {
        const image = new File([Uint8Array.from(atob(data), value => value.charCodeAt(0))], "image.png", { type: "image/png" })
        const entry = { name: "native", isDirectory: true, createReader: () => {
            let read = false
            return { readEntries: (done: (entries: unknown[]) => void) => {
                done(read ? [] : [
                    { name: "image.png", isDirectory: false, file: (done: (file: File) => void) => done(image) },
                    { name: "empty", isDirectory: true, createReader: () => ({ readEntries: (done: (entries: unknown[]) => void) => done([]) }) },
                ]); read = true
            } }
        } }
        const event = new DragEvent("drop", { bubbles: true, cancelable: true })
        Object.defineProperty(event, "dataTransfer", { value: { types: ["Files"], files: [], items: [{ kind: "file", getAsFile: () => null, webkitGetAsEntry: () => entry }] } })
        box.dispatchEvent(event)
    }, data)
    const input = page.locator(".desk_wbox").first(), output = page.locator(".desk_wbox").nth(1)
    await expect(input.getByRole("button", { name: "native", exact: true })).toBeVisible()
    await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "output")
    await output.getByRole("button", { name: "native", exact: true }).click()
    await expect(output.getByRole("button", { name: "image.jpg", exact: true })).toBeVisible()
    await expect(output.getByRole("button", { name: "empty", exact: true })).toBeVisible()
    const pending = page.waitForEvent("download"); await output.getByRole("button", { name: "Download ZIP", exact: true }).click()
    const zip = await pending; await writeFile(".cache/collection-nested.zip", await readFile((await zip.path())!))
    await rename(input.getByRole("button", { name: "native", exact: true }), page, "pictures")
    await expect(output.getByRole("button", { name: "pictures", exact: true })).toBeVisible()
    await context(input.getByRole("button", { name: "pictures", exact: true }), page, "Delete")
    await page.getByRole("dialog", { name: "Delete", exact: true }).getByRole("button", { name: "Delete", exact: true }).click()
    await expect(input.locator(".desk_folder_tile")).toHaveCount(0)
    await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "empty")
})

test("previewing an extra file preserves the folder's selected output format", async ({ page }) => {
    await page.goto("/desk/png-to-jpg"); await upload(page, ["one.png"])
    const output = page.locator(".desk_wbox").nth(1)
    await expect(output.getByRole("button", { name: "one.jpg", exact: true })).toBeVisible()
    await output.locator(".desk_folder_grid").dispatchEvent("contextmenu", { clientX: 900, clientY: 300 })
    await page.getByRole("menuitem", { name: "New file", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "New file", exact: true }); await dialog.getByRole("textbox").fill("note.txt"); await dialog.getByRole("button", { name: "OK", exact: true }).click()
    await output.getByRole("button", { name: "note.txt", exact: true }).click()
    await expect(output.locator(".desk_wbox_head_mime > summary")).toHaveText("text/plain")
    await page.locator("#head_menu > summary").click(); await page.locator('.desk_side_tabs_drop[data-path="desk:conversion"] > summary').click()
    await expect(page.locator(".desk_conversion_menu").getByLabel("Output MIME")).toHaveValue("image/jpeg")
    await page.locator("#head_menu > summary").click(); await output.locator('[data-navigation="previous"]').click()
    await upload(page, ["two.png"])
    await expect(output.getByRole("button", { name: "two.jpg", exact: true })).toBeVisible()
    await expect(output.getByRole("button", { name: "note.txt", exact: true })).toBeVisible()
    await expect(output.locator(".desk_wbox_body_collection")).toHaveAttribute("data-collection-state", "output")
})

test("folder role controls keep their subdued icons across themes", async ({ page }) => {
    await page.goto("/desk/png-to-jpg")
    const original_icon = await page.locator(".desk_wbox").first().locator(".desk_collection_backdrop .desk_collection_icon").elementHandle()
    const original_glyph = await original_icon!.textContent()
    expect(original_glyph?.length).toBeGreaterThan(0)
    for (const theme of ["default", "memory", "fresh"]) {
        const choice = page.locator(`label[for="theme_name_${theme}"]`)
        if (!await choice.isVisible()) await page.locator("#head_theme > summary").click()
        await choice.click()
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
        await expect(page.locator("html")).toHaveClass(/theme_ready/)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
        const input = page.locator(".desk_wbox").first()
        await expect(input.locator(".desk_collection_backdrop")).toHaveCSS("opacity", "0.14")
        await expect(input.locator(".desk_collection_icon").first()).toHaveCSS("font-family", /Jasouza/)
        await expect(input.locator(".desk_wbox_body_collection svg")).toHaveCount(0)
        expect(await original_icon!.evaluate(node => node.isConnected)).toBe(true)
        expect(await original_icon!.textContent()).toBe(original_glyph)
        expect(await input.locator(".desk_collection_backdrop .desk_collection_icon").evaluate((node, original) => node === original, original_icon)).toBe(true)
        await expect(input.locator(".desk_collection_upload")).toBeVisible()
    }
})
