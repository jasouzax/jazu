/* Real Electron local-browser acceptance; no personal server or public network is used. */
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
import { pathToFileURL } from "node:url"

test("local browser navigates, manages compute-scoped pages and retains its profile without receiving the desktop bridge",{timeout:90000},async()=>{
    const root=process.cwd(),profile=await mkdtemp(join(tmpdir(),"jazu-browser-")),require=createRequire(resolve(root,"package.json"))
    const remote=createServer((request,response)=>{
        if (request.url === "/download") { response.setHeader("content-disposition", 'attachment; filename="probe.txt"'); response.end("native download"); return }
        response.setHeader("content-type","text/html");response.end(`<title>Local web fixture</title><h1>${request.url==="/second"?"Second":"First"}</h1>`)
    })
    remote.listen(0,"127.0.0.1");await once(remote,"listening")
    const origin=`http://127.0.0.1:${(remote.address() as {port:number}).port}`
    const desk=createServer((_request,response)=>{response.setHeader("content-type","text/html");response.end(`<title>Local workspace</title><a id="open" href="${origin}/" target="_blank">Open</a>`)})
    desk.listen(0,"127.0.0.1");await once(desk,"listening")
    const runtime=process.env.JAZU_NATIVE_APP?join(resolve(process.env.JAZU_NATIVE_APP),process.platform==="darwin"?"runtime/jazu-runtime.app/Contents":"runtime"):undefined
    const source=runtime?join(runtime,process.platform==="darwin"?"Resources/app":"resources/app"):root
    const installed_build=runtime?(await import(pathToFileURL(join(source,"src/gui/build.ts")).href)).build_gui:build_gui
    const directory=await installed_build(profile),env:NodeJS.ProcessEnv={...process.env,JAZU_GUI_PROCESS:"1",JAZU_GUI_RUNTIME:directory,JAZU_GUI_PROFILE:profile,JAZU_APP_ROOT:profile,JAZU_APP_URL:`http://127.0.0.1:${(desk.address() as {port:number}).port}/desk`}
    delete env.ELECTRON_RUN_AS_NODE
    let app:Awaited<ReturnType<typeof _electron.launch>>|undefined
    try{
        app=await _electron.launch({executablePath:runtime?join(runtime,process.platform==="darwin"?"MacOS/jazu-runtime":process.platform==="win32"?"jazu-runtime.exe":"jazu-runtime"):require("electron"),args:[resolve(source,"src/main.ts")],env:Object.fromEntries(Object.entries(env).filter((item):item is [string,string]=>item[1]!==undefined))})
        const workspace=await app.firstWindow();await workspace.locator("#open").waitFor()
        const browser_open=app.waitForEvent("window");await workspace.locator("#open").click();const toolbar=await browser_open;await toolbar.locator("#address").waitFor()
        const remote_value=async(expression:string)=>app!.evaluate(async({webContents},{origin,expression})=>{const page=webContents.getAllWebContents().find(page=>page.getURL().startsWith(origin));return page?await page.executeJavaScript(expression):null},{origin,expression})
        const wait_url=async(url:string)=>{for(let i=0;i<200;i++){if(await remote_value("location.href")===url)return;await new Promise(resolve=>setTimeout(resolve,25))}throw Error("Browser did not navigate")}
        await wait_url(origin+"/")
        assert.equal(await remote_value("typeof window.require"),"undefined")
        assert.equal(await remote_value("new Promise(resolve=>{let bridged=false;window.addEventListener('message',event=>{if(event.data?.direction==='to_page')bridged=true});window.postMessage({channel:'jazu-host',direction:'to_host',message:{type:'hello'}},location.origin);setTimeout(()=>resolve(bridged),100)})"),false)
        await remote_value("localStorage.setItem('local-workspace','persistent');true")
        await toolbar.locator("#address").fill(origin+"/second");await toolbar.locator("#address").press("Enter");await wait_url(origin+"/second")
        await toolbar.locator('[data-action="back"]').click();await wait_url(origin+"/")
        await toolbar.locator("#address").fill("file:///C:/private");await toolbar.locator("#address").press("Enter");await toolbar.locator("#status").filter({hasText:/HTTP/}).waitFor();assert.equal(await remote_value("location.href"),origin+"/")
        const internal_value = (expression: string) => app!.evaluate(async ({ webContents }, expression) => {
            const contents = webContents.getAllWebContents().find(item => item.getURL().startsWith("browser:"))
            return contents ? contents.executeJavaScript(expression) : null
        }, expression)
        const wait_internal = async (expression: string) => {
            for (let attempt = 0; attempt < 200; attempt++) {
                if (await internal_value(expression)) return
                await new Promise(resolve => setTimeout(resolve, 25))
            }
            throw new Error(`Internal page did not reach expected state: ${expression}; ${await internal_value("document.body.innerText")}`)
        }
        const navigate = async (url: string) => { await toolbar.locator("#address").fill(url); await toolbar.locator("#address").press("Enter") }
        // Use source text for the renderer helper so TSX's function-name annotation is not serialized into another runtime.
        const desktop = (request: unknown) => workspace.evaluate(`new Promise((resolve, reject) => {
            const id = 123456
            const timer = setTimeout(() => { window.removeEventListener("message", receive); reject(new Error("Desktop browser request timed out")) }, 10000)
            const receive = event => {
                const reply = event.data?.message
                if (event.data?.direction !== "to_page" || reply?.type !== "desktop_result" || reply.id !== id) return
                clearTimeout(timer); window.removeEventListener("message", receive)
                if (reply.error) reject(new Error(reply.error.message)); else resolve(reply.result)
            }
            window.addEventListener("message", receive)
            window.postMessage({ channel: "jazu-host", direction: "to_host", message: { type: "desktop", id, request: ${JSON.stringify(request)} } }, location.origin)
        })`)
        await navigate("browser://history")
        await wait_internal("document.querySelectorAll('li').length >= 2")
        assert.match(await internal_value("document.body.innerText"), /Local web fixture/)
        const other = await desktop({ op: "browser_read", profile: "isolated", page: "history" }) as { entries: unknown[] }
        assert.deepEqual(other.entries, [])
        await internal_value("document.querySelector('input[type=search]').value='no-such-visit'; document.querySelector('input[type=search]').dispatchEvent(new Event('input')); true")
        await wait_internal("document.querySelector('[role=status]').textContent === 'No records yet.'")
        await toolbar.locator('[data-action="back"]').click(); await wait_url(origin + "/")
        await app.evaluate(({ webContents }, { origin, destination }) => {
            const contents = webContents.getAllWebContents().find(item => item.getURL().startsWith(origin))!
            return new Promise<void>(resolve => {
                contents.session.once("will-download", (_event, item) => { item.setSavePath(destination); item.once("done", () => resolve()) })
                contents.downloadURL(origin + "/download")
            })
        }, { origin, destination: join(profile, "probe.txt") })
        await navigate("browser://downloads")
        await wait_internal("document.body.innerText.includes('probe.txt (completed)')")
        await internal_value("[...document.querySelectorAll('button')].find(button=>button.textContent==='Remove').click(); true")
        await wait_internal("document.querySelector('[role=status]').textContent === 'No records yet.'")
        assert.equal(await readFile(join(profile, "probe.txt"), "utf8"), "native download")
        const extension = join(profile, "fixture-extension")
        await mkdir(extension)
        await writeFile(join(extension, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "Native fixture", version: "1.0", content_scripts: [{ matches: ["http://127.0.0.1/*"], js: ["content.js"] }] }))
        await writeFile(join(extension, "content.js"), "document.documentElement.dataset.nativeExtension = 'loaded'")
        await app.evaluate(({ dialog }, extension) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [extension] }) }, extension)
        await navigate("browser://extensions")
        await wait_internal("document.body.innerText.includes('Load unpacked extension')")
        await internal_value("[...document.querySelectorAll('button')].find(button=>button.textContent==='Load unpacked extension').click(); true")
        await wait_internal("document.querySelector('li')?.textContent.includes('Native fixture')")
        await navigate(origin + "/second"); await wait_url(origin + "/second")
        for (let attempt = 0; attempt < 100 && await remote_value("document.documentElement.dataset.nativeExtension") !== "loaded"; attempt++) await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(await remote_value("document.documentElement.dataset.nativeExtension"), "loaded")
        await navigate("browser://extensions")
        await wait_internal("document.querySelector('input[type=checkbox]')?.checked === true")
        await internal_value("document.querySelector('input[type=checkbox]').click(); true")
        await wait_internal("document.querySelector('input[type=checkbox]')?.checked === false && !document.querySelector('input[type=checkbox]').disabled")
        await navigate(origin + "/"); await wait_url(origin + "/")
        assert.equal(await remote_value("document.documentElement.dataset.nativeExtension"), undefined)
        await navigate("browser://extensions")
        await wait_internal("document.querySelector('li')?.textContent.includes('Native fixture')")
        await internal_value("[...document.querySelectorAll('button')].find(button=>button.textContent==='Remove').click(); true")
        await wait_internal("document.querySelector('[role=status]').textContent === 'No records yet.'")
        await navigate(origin + "/"); await wait_url(origin + "/")
        const closed=toolbar.waitForEvent("close");await app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().startsWith("data:"))?.close()});await closed
        const reopened=app.waitForEvent("window");await workspace.locator("#open").click();const second=await reopened;await second.locator("#address").waitFor();await wait_url(origin+"/")
        assert.equal(await remote_value("localStorage.getItem('local-workspace')"),"persistent")
        assert.equal(await workspace.title(),"Local workspace")
        const empty_open=app.waitForEvent("window");const accelerator=await app.evaluate(({Menu})=>{const item=Menu.getApplicationMenu()!.getMenuItemById("workspace-new-browser")!;item.click(item,undefined,{} as Electron.KeyboardEvent);return item.accelerator});assert.equal(accelerator,"CmdOrCtrl+N");const empty=await empty_open;await empty.locator("#address").waitFor();assert.equal(await empty.locator("#address").inputValue(),"")
    }finally{
        await app?.close();await new Promise<void>(resolve=>{desk.close(()=>resolve());desk.closeAllConnections()});await new Promise<void>(resolve=>{remote.close(()=>resolve());remote.closeAllConnections()});await rm(profile,{recursive:true,force:true})
    }
})
