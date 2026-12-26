/* Real embedded Electron browser regression. The website, uploads, extension and downloads are isolated local fixtures. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { _electron } from "playwright"
import { createRequire } from "node:module"
import { resolve, join } from "node:path"
import { once } from "node:events"
import { createServer } from "node:http"
import { mkdtemp, rm, mkdir, writeFile, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { build_gui } from "../../../src/gui/build.ts"
import { static_serve_command } from "../../../src/action/serve/static.ts"

test("GUI browsers stay embedded across compute profiles, dialogs, pickers, menus and downloads", { timeout: 180000 }, async () => {
    const root = process.cwd(), fixture = await mkdtemp(join(tmpdir(), "jazu-embedded-browser-")), require = createRequire(resolve(root, "package.json"))
    await mkdir(join(fixture, "downloads")); await mkdir(join(fixture, "upload-folder")); await mkdir(join(fixture, "fixture-extension"))
    await writeFile(join(fixture, "upload.txt"), "upload bytes")
    await writeFile(join(fixture, "upload-folder", "nested.txt"), "folder bytes")
    await writeFile(join(fixture, "fixture-extension", "manifest.json"), JSON.stringify({ manifest_version: 3, name: "Embedded fixture", version: "1.0", content_scripts: [{ matches: ["http://localhost/*"], js: ["content.js"] }] }))
    await writeFile(join(fixture, "fixture-extension", "content.js"), "document.documentElement.dataset.extension = 'loaded'")
    const remote = createServer((request, response) => {
        if (request.url === "/download") { response.setHeader("content-disposition", 'attachment; filename="probe.txt"'); response.end("native download"); return }
        response.setHeader("content-type", "text/html")
        response.end(`<title>Embedded fixture</title><h1>${request.url}</h1><a id="link" href="/second">Second</a><a id="download" href="/download" target="_blank">Download</a><input id="upload" type="file" multiple><input id="folder" type="file" webkitdirectory><script>for(const id of ['upload','folder'])document.getElementById(id).onchange=e=>document.documentElement.dataset[id]=[...e.target.files].map(f=>f.name).join(',')</script>`)
    })
    remote.listen(0, "127.0.0.1"); await once(remote, "listening")
    const port = (remote.address() as { port: number }).port, origin = `http://localhost:${port}`
    const server = await static_serve_command(root, { host: "127.0.0.1", port: "0" })
    if (!server.listening) await once(server, "listening")
    const directory = await build_gui(root), address = `http://127.0.0.1:${(server.address() as { port: number }).port}/desk/`
    const env: NodeJS.ProcessEnv = { ...process.env, JAZU_GUI_PROCESS: "1", JAZU_GUI_RUNTIME: directory, JAZU_GUI_PROFILE: join(fixture, "profile"), JAZU_APP_ROOT: fixture, JAZU_APP_URL: address }
    delete env.ELECTRON_RUN_AS_NODE; delete env.JAZU_PROCESS_WORKER
    let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
    try {
        app = await _electron.launch({ executablePath: require("electron"), args: [resolve(root, "src/main.ts"), "--disable-gpu"], env: Object.fromEntries(Object.entries(env).filter((pair): pair is [string, string] => pair[1] !== undefined)) })
        const page = await app.firstWindow()
        await page.waitForFunction(() => (window as any).jazu_computes_snapshot?.selected === "host-computer")
        await page.waitForFunction(() => !document.querySelector("#main-content")?.hasAttribute("inert"))
        await app.evaluate(({ app }, path) => app.setPath("downloads", path), join(fixture, "downloads"))
        const open = async (url: string) => {
            const count = await page.locator(".desk_wbox").count()
            await app!.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows()[0].webContents.send("jazu-host", { type: "browser_open", url }), url)
            await page.waitForFunction(count => document.querySelectorAll(".desk_wbox").length > count, count)
            const id = await page.locator(".desk_wbox").last().getAttribute("data-window")
            return page.locator(`.desk_wbox[data-window="${id}"]`)
        }
        const value = (expression: string, child = false) => app!.evaluate(async ({ webContents }, { origin, expression, child }) => {
            const contents = webContents.getAllWebContents().find(item => item.getURL().startsWith(origin) && item.session.storagePath!.includes("computer-") === child)
            return contents ? contents.executeJavaScript(expression, true) : null
        }, { origin, expression, child })
        const mouse = async (path: string, selector: string, button: "left" | "right", child = false) => app!.evaluate(async ({ webContents, BrowserWindow }, { url, selector, button, child }) => {
            const contents = webContents.getAllWebContents().find(item => item.getURL() === url && item.session.storagePath!.includes("computer-") === child)!
            BrowserWindow.getAllWindows()[0].focus(); contents.focus()
            await contents.executeJavaScript("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
            const point = await contents.executeJavaScript(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`)
            contents.sendInputEvent({ type: "mouseDown", button, clickCount: 1, ...point })
            contents.sendInputEvent({ type: "mouseUp", button, clickCount: 1, ...point })
        }, { url: origin + path, selector, button, child })
        const wait_value = async (expression: string, expected: unknown, child = false) => {
            for (let index = 0; index < 200; index++) { if (await value(expression, child) === expected) return; await new Promise(resolve => setTimeout(resolve, 25)) }
            throw new Error(`Browser value did not settle: ${expression}; files=${JSON.stringify(await value("[...document.querySelector('#folder').files].map(f=>({name:f.name,path:f.webkitRelativePath}))",child))}; dialogs=${await page.locator('dialog[open]').allTextContents()}; states=${JSON.stringify(await page.locator('.server_site_view').evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.state)))}; contents=${JSON.stringify(await app!.evaluate(({ webContents }) => webContents.getAllWebContents().map(item => ({ url: item.getURL(), profile: item.session.storagePath }))))}`)
        }
        const host = await open(`localhost:${port}/`)
        await host.locator(".server_site_native").waitFor(); await wait_value("location.href", origin + "/")
        assert.equal(await value("typeof window.require"), "undefined")
        assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
        await value("localStorage.setItem('compute','host'); true")
        await page.locator("#head_menu").evaluate(node => node.setAttribute("open", ""))
        await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
        await page.locator('[data-options-for="desk:computes"]').getByRole("button", { name: "Compute", exact: true }).click()
        await page.locator(".desk_item_rename").fill("Browser Child"); await page.locator(".desk_item_rename").press("Enter")
        const child_id = await page.evaluate(() => (window as any).jazu_computes_snapshot.selected)
        assert.notEqual(child_id, "host-computer")
        await page.locator("#head_menu").evaluate(node => node.removeAttribute("open"))
        const child = await open(`localhost:${port}/child`)
        await child.locator(".server_site_native").waitFor(); await wait_value("location.pathname", "/child", true)
        assert.equal(await value("localStorage.getItem('compute')", true), "host")
        await value("localStorage.setItem('compute','child'); true", true)
        assert.equal(await value("localStorage.getItem('compute')"), "host")
        await mouse("/", "h1", "left")
        await page.waitForFunction(() => (window as any).jazu_computes_snapshot.selected === "host-computer")
        await page.locator("#head_menu").evaluate(node => node.setAttribute("open", ""))
        await page.locator(`[data-compute-id="${child_id}"] > details > summary`).click()
        await page.waitForFunction(id => (window as any).jazu_computes_snapshot.selected === id, child_id)
        await page.locator("#head_menu").evaluate(node => node.removeAttribute("open"))
        assert(await child.evaluate(node => node.classList.contains("is_focus")))
        await page.locator("#head_menu").evaluate(node => node.setAttribute("open", ""))
        await page.locator('[data-compute-id="vfs"] > details > summary').click()
        await page.waitForFunction(() => (window as any).jazu_computes_snapshot.selected === "vfs")
        assert.equal(await child.evaluate(node => node.classList.contains("is_focus")), false)
        assert.equal(await host.evaluate(node => node.classList.contains("is_focus")), false)
        await page.locator(`[data-compute-id="${child_id}"] > details > summary`).click()
        await page.waitForFunction(id => (window as any).jazu_computes_snapshot.selected === id, child_id)
        await page.locator("#head_menu").evaluate(node => node.removeAttribute("open"))
        assert(await child.evaluate(node => node.classList.contains("is_focus")))
        await wait_value("document.hasFocus()", true, true)
        await child.locator(".desk_wbox_head_path").fill("browser:///"); await child.locator(".desk_wbox_head_path").press("Enter")
        await child.locator(".server_browser_page").waitFor()
        await child.getByRole("button", { name: "History: browser:///history", exact: true }).click()
        await child.getByText("Embedded fixture", { exact: false }).first().waitFor()
        assert.equal(await child.getByText("This page needs a connection", { exact: false }).count(), 0)
        assert.equal(await page.locator(".desk_wbox_head_download:visible").count(), 0)
        await child.locator(".desk_wbox_head_path").fill(`localhost:${port}/child`); await child.locator(".desk_wbox_head_path").press("Enter")
        await wait_value("location.pathname", "/child", true)
        assert.equal(await value("typeof window.showDirectoryPicker", true), "undefined")
        assert.equal(await value("typeof navigator.storage.getDirectory", true), "function")
        const alert = value("alert('Embedded alert'); true", true)
        await page.locator("dialog[data-browser-dialog]").getByText("Embedded alert").waitFor()
        await page.locator("dialog[data-browser-dialog]").getByRole("button", { name: "OK", exact: true }).click(); await alert
        const prompt = value("window.promptResult=prompt('Embedded prompt','initial'); true", true)
        await page.locator("dialog[data-browser-dialog] input").fill("typed value")
        await page.locator("dialog[data-browser-dialog]").getByRole("button", { name: "OK", exact: true }).click(); await prompt
        assert.equal(await value("window.promptResult", true), "typed value")
        const confirm = value("window.confirmResult=confirm('Embedded confirm'); true", true)
        await page.locator("dialog[data-browser-dialog]").getByRole("button", { name: "Cancel", exact: true }).click(); await confirm
        assert.equal(await value("window.confirmResult", true), false)
        await value("document.querySelector('#upload').click(); true", true)
        const picker = page.locator('.desk_wbox[data-transient="true"]')
        await picker.locator('[data-path="/upload.txt"] .desk_folder_tile').click()
        await picker.getByRole("button", { name: "OK", exact: true }).click()
        await wait_value("document.documentElement.dataset.upload", "upload.txt", true)
        assert.equal(await value("document.querySelector('#upload').files[0].text()", true), "upload bytes")
        await value("document.querySelector('#upload').click(); true", true)
        await picker.getByRole("button", { name: "Cancel", exact: true }).click()
        assert.equal(await value("document.querySelector('#upload').files[0].name", true), "upload.txt")
        await value("document.querySelector('#folder').click(); true", true)
        await picker.locator('[data-path="/upload-folder"] .desk_folder_tile').click()
        await picker.locator('.desk_save_location').getByText('/upload-folder', { exact: true }).waitFor()
        await picker.getByRole("button", { name: "OK", exact: true }).click()
        await wait_value("document.documentElement.dataset.folder", "nested.txt", true)
        assert.equal(await value("document.querySelector('#folder').files[0].webkitRelativePath", true), "upload-folder/nested.txt")
        assert.equal(await value("document.querySelector('#folder').files[0].text()", true), "folder bytes")
        await page.waitForTimeout(100)
        await mouse("/child", "#link", "right", true)
        const menu = page.getByRole("menu", { name: "Browser menu", exact: true })
        await menu.getByRole("menuitem", { name: "Open link in new window", exact: true }).waitFor()
        await value("window.reloadProbe=true; true", true)
        await menu.getByRole("menuitem", { name: "Reload", exact: true }).click(); await menu.waitFor({ state: "detached" })
        await wait_value("window.reloadProbe", undefined, true)
        const windows_before_download = await page.locator(".desk_wbox").count()
        await value("document.querySelector('#download').click(); true", true)
        for (let attempt = 0; attempt < 200; attempt++) { try { if (await readFile(join(fixture, "downloads/probe.txt"), "utf8") === "native download") break } catch {}; await new Promise(resolve => setTimeout(resolve, 25)) }
        assert.equal(await readFile(join(fixture, "downloads/probe.txt"), "utf8"), "native download")
        await page.waitForFunction(count => document.querySelectorAll(".desk_wbox").length === count, windows_before_download)
        assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
        await child.locator(".desk_wbox_head_path").fill("browser:///extensions"); await child.locator(".desk_wbox_head_path").press("Enter")
        await child.getByRole("button", { name: "Load unpacked extension", exact: true }).click()
        await picker.locator('[data-path="/fixture-extension"] .desk_folder_tile').click()
        await picker.locator('.desk_save_location').getByText('/fixture-extension', { exact: true }).waitFor()
        await picker.getByRole("button", { name: "OK", exact: true }).click()
        await child.getByRole("checkbox", { name: "Enabled: Embedded fixture", exact: true }).waitFor()
        await child.locator(".desk_wbox_head_path").fill(`localhost:${port}/child`); await child.locator(".desk_wbox_head_path").press("Enter")
        await wait_value("document.documentElement.dataset.extension", "loaded", true)
        assert.equal(await value("document.documentElement.dataset.extension"), undefined)
        await child.locator(".desk_wbox_head_path").fill("browser:///extensions"); await child.locator(".desk_wbox_head_path").press("Enter")
        await child.getByRole("checkbox", { name: "Enabled: Embedded fixture", exact: true }).uncheck()
        await page.waitForFunction(id => { const input = document.querySelector<HTMLInputElement>(`.desk_wbox[data-window="${id}"] input[type="checkbox"]`); return input && !input.disabled && !input.checked }, await child.getAttribute("data-window"))
        await child.locator(".desk_wbox_head_path").fill(`localhost:${port}/child`); await child.locator(".desk_wbox_head_path").press("Enter")
        await wait_value("document.documentElement.dataset.extension", undefined, true)
        await child.locator(".desk_wbox_head_path").fill("browser:///extensions"); await child.locator(".desk_wbox_head_path").press("Enter")
        await child.getByRole("button", { name: "Remove", exact: true }).click()
        await child.getByRole("checkbox", { name: "Enabled: Embedded fixture", exact: true }).waitFor({ state: "detached" })
        await child.locator(".desk_wbox_head_path").fill(`localhost:${port}/child`); await child.locator(".desk_wbox_head_path").press("Enter")
        await wait_value("location.pathname", "/child", true)
        const windows_before_popup = await page.locator(".desk_wbox").count()
        await mouse("/child", "#link", "right", true)
        await menu.getByRole("menuitem", { name: "Open link in new window", exact: true }).click()
        await page.waitForFunction(count => document.querySelectorAll(".desk_wbox").length === count + 1, windows_before_popup)
        const popup_id = await page.locator(".desk_wbox").last().getAttribute("data-window")
        const popup = page.locator(`.desk_wbox[data-window="${popup_id}"]`)
        await popup.locator(".server_site_native").waitFor()
        await page.waitForFunction(id => document.querySelector(".desk_wbox.is_focus")?.getAttribute("data-window") === id, popup_id)
        await mouse("/child", "h1", "left", true)
        await page.waitForFunction(id => document.querySelector(".desk_wbox.is_focus")?.getAttribute("data-window") === id, await child.getAttribute("data-window"))
        await mouse("/second", "h1", "left", true)
        await page.waitForFunction(id => document.querySelector(".desk_wbox.is_focus")?.getAttribute("data-window") === id, popup_id)
        // A delayed native focus notification must not override the newer desk selection or start a focus echo loop.
        await app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find(item => item.getURL() === url && item.session.storagePath!.includes("computer-"))!.emit("focus"), origin + "/child")
        for (let sample = 0; sample < 60; sample++) {
            assert.equal(await page.locator(".desk_wbox.is_focus").getAttribute("data-window"), popup_id, "popup focus must not bounce back to its parent")
            assert.equal(await page.evaluate(() => (window as any).jazu_computes_snapshot.selected), child_id)
            await page.waitForTimeout(50)
        }
        assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
        const inspected_id = await app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find(contents => contents.getURL() === url && contents.session.storagePath!.includes("computer-"))!.id, origin + "/second")
        await app.evaluate(async ({ webContents }, id) => webContents.fromId(id)!.executeJavaScript("window.inspectorMarker='actual-popup'; true"), inspected_id)
        await popup.locator(".desk_wbox_head_split").click()
        const editor_id = await page.locator(".desk_wbox").last().getAttribute("data-window")
        const editor = page.locator(`.desk_wbox[data-window="${editor_id}"]`)
        await editor.locator('[data-mode="edit"]').click()
        await editor.locator(".server_site_devtools").waitFor()
        assert.equal(await editor.locator(".server_site_canvas").count(), 0)
        const tools_value = async (expression: string) => app!.evaluate(async ({ webContents, BrowserWindow }, { id, expression }) => {
            const source = webContents.fromId(id), tools = source?.devToolsWebContents
            if (!tools || tools.isDestroyed() || !tools.getURL().startsWith("devtools://")) return null
            const surface = BrowserWindow.getAllWindows()[0].contentView.children.find((view: any) => view.webContents === tools)
            if (!surface) throw new Error("DevTools is not embedded")
            if (surface.getBounds().width <= 8 || surface.getBounds().height <= 8) return null
            return tools.executeJavaScript(`(async()=>{const SDK=await import('devtools://devtools/bundled/core/sdk/sdk.js');const target=SDK.TargetManager.TargetManager.instance().primaryPageTarget();if(!target)return null;const result=await target.runtimeAgent().invoke_evaluate({expression:${JSON.stringify(expression)},returnByValue:true});if(result.exceptionDetails)throw new Error('Inspector evaluation failed');return result.result?.value})()`)
        }, { id: inspected_id, expression })
        for (let attempt = 0; attempt < 200 && await tools_value("window.inspectorMarker") !== "actual-popup"; attempt++) await page.waitForTimeout(25)
        assert.equal(await tools_value("window.inspectorMarker"), "actual-popup", JSON.stringify({
            state: await editor.locator(".server_site_view").getAttribute("data-state"),
            source: await app.evaluate(({ webContents }, id) => { const source = webContents.fromId(id)!; return { open: source.isDevToolsOpened(), tools: source.devToolsWebContents?.getURL(), all: webContents.getAllWebContents().map(contents => ({ id: contents.id, url: contents.getURL() })) } }, inspected_id),
        }))
        assert.equal(await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.debugger.isAttached(), inspected_id), true)
        assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
        await app.evaluate(async ({ webContents }, id) => webContents.fromId(id)!.executeJavaScript("document.querySelector('#upload').click(); true", true), inspected_id)
        await picker.locator('[data-path="/upload.txt"] .desk_folder_tile').click()
        await picker.getByRole("button", { name: "OK", exact: true }).click()
        await wait_value("document.documentElement.dataset.upload", "upload.txt", true)
        await app.evaluate(async ({ webContents }, { id, url }) => webContents.fromId(id)!.loadURL(url), { id: inspected_id, url: origin + "/inspected-after-navigation" })
        assert.equal(await tools_value("location.pathname"), "/inspected-after-navigation")
        await editor.locator('[data-mode="view"]').click()
        for (let attempt = 0; attempt < 200 && await app.evaluate(({ webContents }, id) => Boolean(webContents.fromId(id)!.devToolsWebContents), inspected_id); attempt++) await page.waitForTimeout(25)
        assert.equal(await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.devToolsWebContents, inspected_id), null)
        assert.equal(await app.evaluate(async ({ webContents }, id) => webContents.fromId(id)!.executeJavaScript("location.pathname"), inspected_id), "/inspected-after-navigation")
        await editor.locator('[data-mode="edit"]').click()
        await editor.locator(".server_site_devtools").waitFor()
        for (let attempt = 0; attempt < 200 && await tools_value("location.pathname") !== "/inspected-after-navigation"; attempt++) await page.waitForTimeout(25)
        assert.equal(await tools_value("location.pathname"), "/inspected-after-navigation")
        const tools_id = await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.devToolsWebContents!.id, inspected_id)
        await popup.locator(".desk_wbox_head_path").fill("browser:///history"); await popup.locator(".desk_wbox_head_path").press("Enter")
        await popup.locator(".server_browser_page").waitFor()
        await editor.locator(".server_site_devtools").waitFor({ state: "detached" })
        for (let attempt = 0; attempt < 200 && await app.evaluate(({ webContents }, id) => Boolean(webContents.fromId(id)), tools_id); attempt++) await page.waitForTimeout(25)
        assert.equal(await app.evaluate(({ webContents }, id) => Boolean(webContents.fromId(id)), tools_id), false)
        assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
    } finally {
        await app?.close()
        await new Promise<void>(done => { server.close(() => done()); server.closeAllConnections() })
        await new Promise<void>(done => { remote.close(() => done()); remote.closeAllConnections() })
        await rm(fixture, { recursive: true, force: true })
    }
})
