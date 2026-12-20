import { app, BrowserWindow } from "electron"
import { resolve } from "node:path"
import { writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { browser_profile, inherit_browser_profile } from "../../../src/gui/browser.ts"
app.setPath("userData", resolve(".cache/profile-probe-" + Date.now()))
app.commandLine.appendSwitch("disable-gpu")
let stage = "starting"
setTimeout(() => { writeFileSync(resolve('.cache/native-profile-result.json'), 'Timed out: ' + stage); app.exit(1) }, 90000).unref()
app.whenReady().then(async () => {
    const fixture = resolve('.cache/native-profile-fixture.html')
    writeFileSync(fixture, '<!doctype html><title>Profile probe</title>')
    const page = pathToFileURL(fixture).href, origin = 'https://profile.example.test/'
    const source = browser_profile()
    const parent = new BrowserWindow({ show: false, webPreferences: { session: source, sandbox: true } })
    stage = "loading parent"; await parent.loadURL(page)
    await source.cookies.set({ url: origin, name: "parent", value: "logged-in", expirationDate: Date.now() / 1000 + 3600 })
    await parent.webContents.executeJavaScript(`localStorage.setItem('inherited','parent'); new Promise((resolve,reject)=>{const r=indexedDB.open('probe',1);r.onupgradeneeded=()=>r.result.createObjectStore('items');r.onsuccess=()=>{const t=r.result.transaction('items','readwrite');t.objectStore('items').put('parent','key');t.oncomplete=()=>{r.result.close();resolve(true)}};r.onerror=()=>reject(r.error)})`)
    stage = "inheriting profile"; await inherit_browser_profile("probe-child", "host-computer")
    const childProfile = browser_profile("probe-child")
    const child = new BrowserWindow({ show: false, webPreferences: { session: childProfile, sandbox: true } })
    stage = "loading child"; await child.loadURL(page)
    const cookies = await childProfile.cookies.get({ name: "parent" })
    const storage = await child.webContents.executeJavaScript(`({inherited:localStorage.getItem('inherited')})`)
    const idb = await child.webContents.executeJavaScript(`new Promise((resolve,reject)=>{const r=indexedDB.open('probe',1);r.onsuccess=()=>{const t=r.result.transaction('items');const q=t.objectStore('items').get('key');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)};r.onerror=()=>reject(r.error)})`)
    await child.webContents.executeJavaScript(`localStorage.setItem('inherited','child')`)
    await childProfile.cookies.set({ url: origin, name: "child", value: "child-only" })
    const unchanged = await parent.webContents.executeJavaScript(`localStorage.getItem('inherited')`)
    const parentCookies = await source.cookies.get({ name: "child" })
    stage = "checking script/site profile identity"
    process.env.JAZU_GUI_PROCESS = "1"
    const { Web } = await import("../../../src/server/browser/web.ts")
    Web.keep_alive = true
    Web.computer_session = async (computer, parent) => {
        if (computer && parent) await inherit_browser_profile(computer, parent)
        return browser_profile(computer)
    }
    const script = new Web(page, { computer: "probe-child", parent_computer: "host-computer" })
    const hostScript = new Web(page)
    const scriptProfileShared = (await script.contents()).session === childProfile
    const hostProfileShared = (await hostScript.contents()).session === source
    writeFileSync(resolve('.cache/native-profile-result.json'), JSON.stringify({ cookies: cookies.map(c=>[c.name,c.value]), storage, idb, unchanged, parentCookies: parentCookies.length, scriptProfileShared, hostProfileShared }))
    if (cookies[0]?.value !== "logged-in" || storage.inherited !== "parent" || idb !== "parent" || unchanged !== "parent" || parentCookies.length) throw new Error("Profile isolation failed")
    if (!scriptProfileShared || !hostProfileShared) throw new Error("Scripts and sites use different browser profiles")
    await script.close(); await hostScript.close()
    child.destroy(); parent.destroy(); app.exit(0)
}).catch(error => { writeFileSync(resolve('.cache/native-profile-result.json'), stage + ': ' + String(error.stack || error)); app.exit(1) })
