/* Optional real Electron acceptance check; run npm run app:build && npm run test:app on a graphical host. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { _electron } from "playwright"
import { createRequire } from "node:module"
import { resolve, dirname } from "node:path"
import { once } from "node:events"
import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { static_serve_command } from "../../../src/action/serve/static.ts"
import { build_gui } from "../../../src/gui/build.ts"
import { parse_cli } from "../../../src/cli/parse.ts"
import { load_cli_config } from "../../../src/cli/config.ts"
import { process_graph } from "../../../src/cli/schedule.ts"
import { process_launcher } from "../../../src/cli/schedule/process.ts"
import { serve_command } from "../../../src/action/serve.ts"

test("Electron retains the live contour globe after a remembered slow session", async () => {
    const root = process.cwd(), require = createRequire(resolve(root, "package.json"))
    const native_root = await mkdtemp(join(tmpdir(), "jazu-background-"))
    const server = await static_serve_command(root, { host: "127.0.0.1", port: "0" })
    if (!server.listening) await once(server, "listening")
    const directory = await build_gui(root)
    const env: NodeJS.ProcessEnv = { ...process.env, JAZU_GUI_PROCESS: "1", JAZU_GUI_RUNTIME: directory, JAZU_GUI_PROFILE: join(native_root, "profile"), JAZU_APP_ROOT: native_root, JAZU_APP_URL: `http://localhost:${(server.address() as { port: number }).port}/desk/` }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.JAZU_PROCESS_WORKER
    let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
    try {
        app = await _electron.launch({ executablePath: require("electron"), args: [resolve(root, "src/main.ts")], env: Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)), timeout: 45000 })
        const page = await app.firstWindow()
        await page.waitForSelector("#desk")
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        await page.evaluate(() => localStorage.setItem('jazu_bg_slow', String(Date.now())))
        await page.reload()
        await page.waitForSelector('.background.ready:not(.static)', { timeout: 30000 })
        const first_frame = await page.evaluate(() => {
            const canvas = document.querySelector<HTMLCanvasElement>('.background_canvas')!, gl = canvas.getContext('webgl')!
            const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram
            return { width: canvas.width, height: canvas.height, lost: gl.isContextLost(), spin: gl.getUniform(program, gl.getUniformLocation(program, 'globe_spin')!) as number }
        })
        assert(first_frame.width > 1 && first_frame.height > 1 && !first_frame.lost)
        await page.waitForFunction(previous => {
            const gl = document.querySelector<HTMLCanvasElement>('.background_canvas')!.getContext('webgl')!, program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram
            return gl.getUniform(program, gl.getUniformLocation(program, 'globe_spin')!) > previous
        }, first_frame.spin)
        await page.screenshot({ path: join(root, '.cache/gui-background.png') })
        await page.goto(env.JAZU_APP_URL! + '?bg=static')
        await page.waitForSelector('.background.static')
    } finally {
        if (app) await app.close()
        await new Promise<void>(resolve => { server.close(() => resolve()); server.closeIdleConnections() })
        assert.equal(dirname(native_root), resolve(tmpdir()))
        await rm(native_root, { recursive: true, force: true })
    }
})

test("Electron opens the desk with isolated native IPC and rejects external navigation", async () => {
    const root = process.cwd(), require = createRequire(resolve(root, "package.json"))
    const native_root = await mkdtemp(join(tmpdir(), "jazu-desktop-"))
    await writeFile(join(native_root, "native.txt"), "Native filesystem fixture")
    const server = await static_serve_command(root, { host: "127.0.0.1", port: "0" })
    if (!server.listening) await once(server, "listening")
    const directory = await build_gui(root)
    const env: NodeJS.ProcessEnv = { ...process.env, JAZU_GUI_PROCESS: "1", JAZU_GUI_RUNTIME: directory, JAZU_GUI_PROFILE: join(native_root, "profile"), JAZU_APP_ROOT: native_root, JAZU_APP_URL: `http://localhost:${(server.address() as { port: number }).port}/desk` }
    delete env.ELECTRON_RUN_AS_NODE
    if(process.platform==="win32")env.JAZU_HOST_SHELL=join(process.env.SYSTEMROOT??"C:\\Windows","System32/cmd.exe")
    let app: Awaited<ReturnType<typeof _electron.launch>> | undefined, old_clipboard: string | undefined
    try {
        app = await _electron.launch({ executablePath: require("electron"), args: [resolve(root, "src/main.ts")], env: Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)), timeout: 30000 })
        const page = await app.firstWindow()
        await page.waitForSelector("#desk")
        await page.waitForFunction(() => !document.querySelector("#main-content")?.hasAttribute("inert"))
        assert.equal(await page.evaluate(() => typeof (window as any).require), "undefined")
        const hello = await page.evaluate<string>(`new Promise(resolve => {
            const listener = event => { if (event.data?.direction === "to_page" && event.data.message?.type === "hello") { window.removeEventListener("message", listener); resolve(event.data.message.extension) } }
            window.addEventListener("message", listener)
            window.postMessage({ channel: "jazu-host", direction: "to_host", message: { type: "hello" } }, location.origin)
        })`)
        assert.equal(hello, "electron")
        await page.waitForSelector("[data-native-desktop]", { state: "attached" })
        const rpc = (request: unknown) => page.evaluate<any>(`(${(String.raw`request => new Promise((resolve, reject) => {
            const id = Math.floor(Math.random() * 1000000) + 100000
            const timer = setTimeout(() => { window.removeEventListener("message", listener); reject(new Error("Desktop RPC timeout")) }, 10000)
            const listener = event => {
                if (event.data?.direction !== "to_page" || event.data.message?.type !== "desktop_result" || event.data.message.id !== id) return
                window.removeEventListener("message", listener); clearTimeout(timer); resolve(event.data.message)
            }
            window.addEventListener("message", listener)
            window.postMessage({ channel: "jazu-host", direction: "to_host", message: { type: "desktop", id, request } }, location.origin)
        })`)})(${JSON.stringify(request)})`)
        const native = await rpc({ op: "info" })
        old_clipboard = (await rpc({ op: "clipboard_read" })).result.text
        assert.equal(native.result.root, native_root)
        const read = await rpc({ op: "fs", request: { op: "read", path: "/native.txt", offset: 0, length: 100 } })
        assert.equal(Buffer.from(read.result.data, "base64").toString(), "Native filesystem fixture")
        await rpc({ op: "fs", request: { op: "write", path: "/saved.txt", offset: 0, data: Buffer.from("From Electron").toString("base64"), truncate: true } })
        assert.equal(await readFile(join(native_root, "saved.txt"), "utf8"), "From Electron")
        assert((await rpc({ op: "fs", request: { op: "read", path: "/../outside", offset: 0, length: 10 } })).error)
        assert((await rpc({ op: "fs", request: { op: "remove", path: "/", recursive: true } })).error)
        assert((await rpc({ op: "place", id: "5]; exec bad", rect: { x: 0, y: 0, width: 10, height: 10 } })).error)
        // The file tree uses the same IPC-backed handles as editor save/open, rather than a separate display-only list.
        await page.locator("#head_menu").evaluate(node => node.setAttribute("open", ""))
        await page.locator('.desk_side_tabs_drop[data-path="file:///"] > summary').click()
        await page.locator("[data-native-desktop] > summary").click()
        await app.evaluate(({clipboard})=>clipboard.writeText("JAZU clipboard baseline"))
        await page.getByRole("button", { name: "Read clipboard", exact: true }).click()
        await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>('[data-native-desktop] textarea')?.value === "JAZU clipboard baseline")
        await page.locator('[data-native-desktop] textarea').fill("JAZU native clipboard fixture")
        await page.getByRole("button", { name: "Write clipboard", exact: true }).click()
        for(let attempt=0;attempt<100;attempt++){if(await app.evaluate(async({clipboard})=>(await clipboard.readText())==="JAZU native clipboard fixture"))break;await new Promise(resolve=>setTimeout(resolve,25))}
        await page.locator('[data-native-desktop] textarea').fill("")
        await page.getByRole("button", { name: "Read clipboard", exact: true }).click()
        await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>('[data-native-desktop] textarea')?.value === "JAZU native clipboard fixture")
        await page.locator("#head_menu").evaluate(node => node.removeAttribute("open"))
        await page.keyboard.press("Control+Enter")
        const path = page.locator(".desk_wbox_head_path:visible").last()
        await path.fill("file:///native.txt"); await path.press("Enter")
        const editor = page.locator(".desk_wbox_body_text_input:visible").last()
        await editor.waitFor()
        assert.equal(await editor.inputValue(), "Native filesystem fixture")
        const edited_window = await editor.evaluate(node => node.closest<HTMLElement>(".desk_wbox")!.id)
        await editor.fill("Saved from the native desk editor")
        await page.keyboard.press("Control+s")
        await page.waitForFunction(id => {
            const button = document.getElementById(id)?.querySelector<HTMLButtonElement>(".desk_wbox_head_save")
            return button && !button.disabled && !button.classList.contains("is_dirty")
        }, edited_window).catch(async error => {
            throw new Error(`${error.message}; save status=${JSON.stringify(await page.locator(`#${edited_window} .desk_wbox_head_status`).allTextContents())}; dialogs=${JSON.stringify(await page.locator('dialog[open]').allTextContents())}`)
        })
        assert.equal(await readFile(join(native_root, "native.txt"), "utf8"), "Saved from the native desk editor")
        const navigate = async (target: string) => {
            await page.evaluate(target => { const link = document.createElement("a"); link.id = "native-navigation-test"; link.href = target; link.textContent = "Navigate"; document.body.append(link) }, target)
            await page.locator("#native-navigation-test").evaluate(node => (node as HTMLAnchorElement).click())
            await page.waitForFunction(target => location.pathname.replace(/\/$/, "") === target && !document.querySelector("#main-content")?.hasAttribute("inert"), target)
            await page.locator("#native-navigation-test").evaluate(node => node.remove())
        }
        await navigate("/projects/jazu")
        await page.waitForSelector("[data-native-desktop]", { state: "attached" })
        await navigate("/desk")
        await page.waitForSelector("[data-native-desktop]", { state: "attached" })
        await page.keyboard.press("Control+Enter")
        const reopened = page.locator(".desk_wbox_head_path:visible").last()
        await reopened.fill("file:///native.txt"); await reopened.press("Enter")
        await page.waitForFunction(() => [...document.querySelectorAll<HTMLTextAreaElement>(".desk_wbox_body_text_input")].some(input => input.getClientRects().length && input.value === "Saved from the native desk editor"))
        const origin = await page.evaluate(() => location.origin)
        await page.evaluate(target => location.assign(target), `http://127.0.0.1:${(server.address() as {port:number}).port}/desk`)
        await page.waitForTimeout(300)
        assert.equal(await page.evaluate(() => location.origin), origin)
    } finally {
        if (app) { if (old_clipboard !== undefined) await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), old_clipboard).catch(() => {}); await app.close() }
        await new Promise<void>(resolve => { server.close(() => resolve()); server.closeIdleConnections() })
        await rm(native_root, { recursive: true, force: true })
    }
})

test("Electron retains Host Computer across project navigation", { timeout: 90000 }, async () => {
    const root = process.cwd(), require = createRequire(resolve(root, "package.json")), native_root = await mkdtemp(join(tmpdir(), "jazu-host-navigation-"))
    await writeFile(join(native_root, "native.txt"), "Native project fixture")
    const server = await static_serve_command(root, { host: "127.0.0.1", port: "0", out: process.env.JAZU_TEST_OUT || "dist" })
    if (!server.listening) await once(server, "listening")
    const directory = await build_gui(root)
    const env: NodeJS.ProcessEnv = { ...process.env, JAZU_GUI_PROCESS: "1", JAZU_GUI_RUNTIME: directory, JAZU_GUI_PROFILE: join(native_root, "profile"), JAZU_APP_ROOT: native_root, JAZU_APP_URL: `http://localhost:${(server.address() as { port: number }).port}/desk/` }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.JAZU_PROCESS_WORKER
    let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
    try {
        app = await _electron.launch({ executablePath: require("electron"), args: [resolve(root, "src/main.ts"), "--disable-gpu"], env: Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)) })
        const page = await app.firstWindow()
        await page.waitForFunction(() => (window as any).jazu_computes_snapshot?.selected === "host-computer")
        for (const path of ["/projects/jazu", "/privacy", "/desk"]) {
            await page.evaluate(path => { const link = document.createElement("a"); link.href = path; document.body.append(link); link.click(); link.remove() }, path)
            await page.waitForFunction(path => document.querySelector<HTMLElement>(".desk_site_map")?.dataset.sitePath === path, path)
            await page.waitForFunction(() => (window as any).jazu_computes_snapshot?.list.some((item: any) => item.id === "host-computer"))
        }
        const content = await page.evaluate<string>(String.raw`new Promise((done, reject) => {
            const id = 1900000000, timer = setTimeout(() => reject(new Error("Native file read timed out")), 10000)
            const listen = event => {
                if (event.data?.direction !== "to_page" || event.data.message?.type !== "desktop_result" || event.data.message.id !== id) return
                clearTimeout(timer); window.removeEventListener("message", listen)
                if (event.data.message.error) reject(new Error(event.data.message.error.message)); else done(atob(event.data.message.result.data))
            }
            window.addEventListener("message", listen)
            window.postMessage({ channel: "jazu-host", direction: "to_host", message: { type: "desktop", id, request: { op: "fs", request: { op: "read", path: "/native.txt", offset: 0, length: 100 } } } }, location.origin)
        })`)
        assert.equal(content, "Native project fixture")
    } finally { await app?.close(); await new Promise<void>(done => { server.close(() => done()); server.closeAllConnections() }); await rm(native_root, { recursive: true, force: true }) }
})

test("the public GUI action launches a visible window before reporting scheduler readiness", { timeout: 30000 }, async () => {
    const root = await mkdtemp(join(tmpdir(), "jazu-gui-action-"))
    let child: Awaited<ReturnType<ReturnType<typeof process_launcher>>> | undefined
    try {
        execFileSync("git", ["init", "--initial-branch=feat/public-desktop", root], { stdio: "ignore", windowsHide: true })
        await mkdir(join(root, "dist"), { recursive: true })
        await writeFile(join(root, "config.json"), '{"base_url":"https://example.com"}')
        await writeFile(join(root, "dist/.jazu_output.json"), "{}")
        await writeFile(join(root, "dist/index.html"), '<main>Portfolio home fixture</main>')
        const invocation = parse_cli(["-g", `--user-data-dir=${join(root, "profile")}`, "--disable-gpu"]), loaded = await load_cli_config(invocation, root, root)
        child = await process_launcher(invocation, loaded)(process_graph(invocation)[0], new Map())
        await Promise.race([child.ready,child.done.then(code=>{throw new Error(`GUI exited before visible readiness (${code})`)})])
        await child.stop(); await child.done
    } finally { await child?.stop(); await rm(root, { recursive: true, force: true }) }
})

test("Electron pins the local TLS certificate without adding certificate UI", { timeout: 180000 }, async () => {
    const root = await mkdtemp(join(tmpdir(), "jazu-gui-tls-")), require = createRequire(import.meta.url)
    let server: Awaited<ReturnType<typeof serve_command>> | undefined, app: Awaited<ReturnType<typeof _electron.launch>> | undefined
    try {
        await mkdir(join(root, "dist/desk"), { recursive: true })
        await writeFile(join(root, "config.json"), '{"base_url":"https://example.com"}')
        await writeFile(join(root, "dist/.jazu_output.json"), "{}")
        await writeFile(join(root, "dist/desk/index.html"), '<div id="desk">TLS fixture</div>')
        server = await serve_command(root, { static: true, https: true, host: "127.0.0.1", port: "0" })
        const directory = await build_gui(root)
        const env: NodeJS.ProcessEnv = { ...process.env, JAZU_GUI_PROCESS: "1", JAZU_GUI_RUNTIME: directory, JAZU_GUI_PROFILE: join(root, "profile"), JAZU_APP_URL: `${server.url.origin}/desk`, JAZU_TLS_FINGERPRINT: server.fingerprint }
        delete env.ELECTRON_RUN_AS_NODE; delete env.JAZU_PROCESS_WORKER
        app = await _electron.launch({ executablePath: require("electron"), args: [resolve("src/main.ts"), "--disable-gpu"], env: Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)) })
        const page = await app.firstWindow(); await page.waitForSelector("#desk")
        assert.equal(await page.locator("#jazu-lan-certificate").count(), 0)
        assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true)
        assert.equal(await page.evaluate(() => window.isSecureContext), true)
    } finally { await app?.close(); await server?.close(); await rm(root, { recursive: true, force: true }) }
})


test("Electron guest footer identifies its app connection while privileged host access stays locked", { timeout: 90000 }, async () => {
    const root = process.cwd(), require = createRequire(resolve(root, "package.json"))
    const native_root = await mkdtemp(join(tmpdir(), "jazu-native-footer-"))
    const server = await static_serve_command(root, { host: "127.0.0.1", port: "0", out: process.env.JAZU_TEST_OUT || "dist" })
    if (!server.listening) await once(server, "listening")
    const directory = await build_gui(root)
    const env: NodeJS.ProcessEnv = { ...process.env, JAZU_GUI_PROCESS: "1", JAZU_GUI_RUNTIME: directory, JAZU_GUI_PROFILE: join(native_root, "profile"), JAZU_APP_ROOT: native_root, JAZU_GUI_ACCOUNT_LOGIN: "1", JAZU_APP_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}/privacy/` }
    delete env.ELECTRON_RUN_AS_NODE; delete env.JAZU_PROCESS_WORKER
    let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
    try {
        app = await _electron.launch({ executablePath: require("electron"), args: [resolve(root, "src/main.ts")], env: Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)), timeout: 45000 })
        const page = await app.firstWindow()
        await page.waitForFunction(() => document.querySelector('.site_foot_source')?.textContent === 'app' && document.querySelector('.site_foot_environment')?.getAttribute('data-state') === 'ready')
        assert.equal(await page.locator('[data-native-desktop]').count(), 0)
        const access = await page.evaluate<string>(`new Promise(resolve => {
            const listener = event => {
                if (event.data?.direction !== 'to_page' || event.data.message?.type !== 'desktop_result' || event.data.message.id !== 100000) return
                window.removeEventListener('message', listener); resolve(event.data.message.error?.code)
            }
            window.addEventListener('message', listener)
            window.postMessage({ channel: 'jazu-host', direction: 'to_host', message: { type: 'desktop', id: 100000, request: { op: 'info' } } }, location.origin)
        })`)
        assert.equal(access, 'EACCES')
        await page.evaluate(() => document.dispatchEvent(new Event('jazu:auth')))
        assert.equal(await page.locator('.site_foot_source').textContent(), 'app')
        await page.reload()
        await page.waitForFunction(() => document.querySelector('.site_foot_source')?.textContent === 'app' && document.querySelector('.site_foot_environment')?.getAttribute('data-state') === 'ready')
    } finally {
        await app?.close()
        await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() })
        await rm(native_root, { recursive: true, force: true })
    }
})
