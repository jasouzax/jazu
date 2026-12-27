/** Browser fixture: the real settings form in front of a real Editor on a disposable checkout. No site build needed. */
import { createServer } from "node:http"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { buildSync } from "esbuild"
import { Editor } from "../src/server/editor/index.ts"

let root = "", editor: Editor
function reset(): void {
    if (root) rmSync(root, { recursive: true, force: true })
    root = mkdtempSync(join(tmpdir(), "jazu-settings-browser-")); mkdirSync(join(root, "content"))
    writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} } }))
    writeFileSync(join(root, "content", "site.xml"), '<page path="/" name="Home"><hero name="Home"/></page>\n\n<project id="demo" name="Demo" date="2026-01-02"><research/></project>\n\n<project id="demo" name="Demo" date="2026-01-02" lang="ja"><research/></project>\n')
    writeFileSync(join(root, ".gitignore"), ".server/\n.cache/\n/content/\n")
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { stdio: "ignore" })
    git("init", "-b", "feat/fixture"); git("add", "."); git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "fixture")
    editor = new Editor(root, async () => {})
}
const source = `
import { project_settings_form, private_project_list, project_visibility_control } from "./desk/menu/project_settings.ts"
const text = JSON.parse(document.getElementById("text").textContent)
const command = async input => { const response = await fetch("/editor", { method: "POST", body: JSON.stringify(input) }); const value = await response.json(); if (!response.ok) throw new Error(value.error); return value.data }
window.events = []
window.open_private = async () => document.body.append(await private_project_list({ lang: "en", command, text: key => text.en[key] ?? key, choose: id => window.events.push("chose:" + id) }))
window.open_form = async lang => document.body.append(await project_settings_form({ id: "demo", lang, command, text: key => text[lang][key] ?? key, dirty: value => window.events.push("dirty:" + value), saved: value => window.events.push("saved:" + value), removed: () => window.events.push("removed") }))
window.outline_ready = true
window.open_visibility = async () => document.body.append(await project_visibility_control({ id: "demo", lang: "en", command, text: key => text.en[key] ?? key, ready: () => window.outline_ready, saved: async () => window.events.push("visibility-saved") }))
`
const bundle = buildSync({ stdin: { contents: source, resolveDir: process.cwd() }, bundle: true, write: false, format: "esm" }).outputFiles[0].text
const languages = JSON.parse(readFileSync("config.json", "utf8")).languages
const server = createServer(async (request, response) => {
    if (request.url === "/app.js") { response.writeHead(200, { "content-type": "text/javascript" }); response.end(bundle); return }
    if (request.url === "/editor") {
        let body = ""; for await (const part of request) body += part
        try { const data = await editor.command(JSON.parse(body)); response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ data })) }
        catch (error) { response.writeHead(409, { "content-type": "application/json" }); response.end(JSON.stringify({ error: (error as Error).message })) }
        return
    }
    if (request.url === "/") reset()
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html><meta charset="utf-8"><title>settings</title><script id="text" type="application/json">${JSON.stringify(languages).replaceAll("<", "\\u003c")}</script><script type="module" src="/app.js"></script>`)
})
reset()
server.listen(8137, "127.0.0.1")
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { server.close(); server.closeAllConnections(); rmSync(root, { recursive: true, force: true }) })
