/** The content manager's screens driving a real Editor. Needs the files the site loader needs. */
import { test, expect, type Page } from "@playwright/test"
import { build } from "esbuild"
import { spawn, type ChildProcess } from "node:child_process"
import { fileURLToPath } from "node:url"
import { readFileSync } from "node:fs"

const top = fileURLToPath(new URL("../", import.meta.url))
const config = JSON.parse(readFileSync(new URL("../config.json", import.meta.url), "utf8"))
const cms_text = config.languages.en, cms_close_icon = String.fromCodePoint(parseInt(config.icons.close, 16))
let script = "", server: ChildProcess
test.beforeAll(async () => {
    const out = await build({ stdin: { contents: `import { open_manager } from "./desk/site/cms_manager.ts"; open_manager(input => window.command(input), key => window.cms_text["cms_" + key] ?? key, window.cms_close_icon)`, resolveDir: top, loader: "js" }, bundle: true, write: false, jsx: "automatic",
        plugins: [{ name: "no-navigation", setup(b) {
            b.onResolve({ filter: /^\.\/spa\.ts$/ }, () => ({ path: "spa", namespace: "stub" }))
            b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const navigate = async () => {}" }))
        } }] })
    script = out.outputFiles[0].text
})
test.beforeEach(async ({ page }) => {
    server = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./cms_manager_server.ts", import.meta.url))], { cwd: top, stdio: ["ignore", "inherit", "inherit", "ipc"] })
    await new Promise(resolve => server.once("message", resolve))
    let next = 0
    await page.exposeFunction("ask", (input: object) => new Promise(resolve => {
        const id = ++next, listen = (reply: any) => { if (reply.id === id) { server.off("message", listen); resolve(reply) } }
        server.on("message", listen); server.send({ id, input })
    }))
    await page.route("https://cms.test/**", route => route.fulfill({ contentType: "text/html", body: '<html lang="en"><body></body></html>' }))
    await page.goto("https://cms.test/")
    await page.evaluate(({ labels, glyph }) => { (window as any).cms_text = labels; (window as any).cms_close_icon = glyph }, { labels: cms_text, glyph: cms_close_icon })
    await page.addScriptTag({ content: "window.command = async input => { const reply = await window.ask(input); if (reply.error) throw new Error(reply.error); return reply.data }" })
    await page.addScriptTag({ content: script })
})
test.afterEach(() => { server.disconnect() })

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).last()
const rows = (page: Page) => page.locator(".cms_body li button")
const create = async (page: Page, kind: string, title: string) => {
    await page.locator(".cms_body select").selectOption(kind)
    await page.locator("dialog[data-value-dialog] input").fill(title)
    await button(page, "Continue").click()
    await button(page, "Save").click()
    await expect(rows(page).filter({ hasText: title }).first()).toContainText("Draft")
}

test("a draft blog can be written, translated and deleted", async ({ page }) => {
    await create(page, "blog", "Field Notes")
    await rows(page).filter({ hasText: "Field Notes" }).click()
    await page.locator("details details > summary").click()
    await button(page, "Edit text").click()
    await page.locator(".cms_text_dialog textarea").fill("## Written here")
    await button(page, "Save").click()
    await expect(page.locator(".cms_text_dialog [role=status]")).toHaveText("File saved.")
    await button(page, "Close").click()
    await page.locator("select[aria-label='Add translation']").selectOption("ja")
    await button(page, "Save").click()
    await expect(rows(page).filter({ hasText: "Field Notes" })).toHaveCount(2)
    await rows(page).filter({ hasText: "[ja]" }).click()
    await button(page, "Delete").click()
    await button(page, "Continue").click()
    await expect(rows(page).filter({ hasText: "Field Notes" })).toHaveCount(1)
})
test("pages, projects and events save, and a feature page installs its plugin", async ({ page }) => {
    for (const kind of ["page", "project", "event"]) await create(page, kind, `My ${kind}`)
    await button(page, "Packages").click()
    await button(page, "New feature page").click()
    await page.locator("dialog[data-value-dialog] input").fill("Team")
    await button(page, "Continue").click()
    await button(page, "Save").click()
    await expect(rows(page).filter({ hasText: "Team" })).toContainText("Draft")
})
test("site settings are saved", async ({ page }) => {
    await button(page, "Site").click()
    await page.getByLabel("Site name").fill("After")
    await button(page, "Save").click()
    await expect(page.locator("[role=status]").first()).toHaveText(/^Saved\./)
    await expect(page.getByLabel("Site name")).toHaveValue("After")
})
