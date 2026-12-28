/** The content manager's screens against a stand-in server; no site build is needed. */
import { test, expect, type Page } from "@playwright/test"
import { build } from "esbuild"
import { fileURLToPath } from "node:url"
import { readFileSync } from "node:fs"

const config = JSON.parse(readFileSync(new URL("../config.json", import.meta.url), "utf8"))
const cms_text = config.languages.en, cms_close_icon = String.fromCodePoint(parseInt(config.icons.close, 16))

const stand_in = `
import { open_manager } from "./desk/site/cms_manager.ts"
const log = window.log = [], files = { "content/media/a.png": "", "content/blogs/c/index.md": "# Hello" }
const post = { tag: "blog", attrs: { id: "c", name: "Chaos", lang: "en" }, text: "", children: [{ tag: "window", attrs: { path: "c/index.md" }, text: "", children: [] }] }
const rule = (attrs, required, children = []) => ({ attrs, required, children, bools: [] })
const schema = { rules: { blog: rule(["id", "name", "lang", "cover"], ["id", "name"], ["window"]), page: rule(["path", "name", "lang"], ["path", "name"]), window: rule(["path"], []) }, components: {}, roots: ["page", "blog"], languages: ["en", "ja"] }
open_manager(async input => {
    log.push(input)
    if (input.action === "cms_schema") return structuredClone(schema)
    if (input.action === "cms_list") return { entries: [{ file: "content/blogs/c.xml", index: 0, tag: "blog", key: "c", name: "Chaos", lang: "en" }], files: Object.keys(files).map(path => ({ path, size: 1 })), packages: [] }
    if (input.action === "cms_read") return { revision: "r", block: structuredClone(post), xml: "<blog/>" }
    if (input.action === "file_read") return { revision: "r", text: files[input.file] }
    if (input.action === "file_write") files[input.file] = input.text
    if (input.action === "settings_read") return { revision: "r", values: { site_name: "Example" }, themes: ["default"] }
    return {}
}, key => window.cms_text["cms_" + key] ?? key, window.cms_close_icon)`
let script = ""
test.beforeAll(async () => {
    const out = await build({ stdin: { contents: stand_in, resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "js" }, bundle: true, write: false, jsx: "automatic",
        plugins: [{ name: "no-navigation", setup(b) {
            b.onResolve({ filter: /^\.\/spa\.ts$/ }, () => ({ path: "spa", namespace: "stub" }))
            b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const navigate = async url => { window.visited = url.pathname }" }))
        } }] })
    script = out.outputFiles[0].text
})
test.beforeEach(async ({ page }) => {
    await page.route("https://cms.test/**", route => route.fulfill({ contentType: "text/html", body: '<html lang="en"><body></body></html>' }))
    await page.goto("https://cms.test/")
    await page.evaluate(({ labels, glyph }) => { (window as any).cms_text = labels; (window as any).cms_close_icon = glyph }, { labels: cms_text, glyph: cms_close_icon })
    await page.addScriptTag({ content: script })
})
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).last()
const sent = (page: Page, action: string) => page.evaluate(name => (window as any).log.filter((item: any) => item.action === name), action)
const open_blog = async (page: Page) => { await page.locator(".cms_body li button").click(); await expect(page.locator(".cms_node").first()).toBeVisible() }

test("a configured third language supplies manager/settings labels and command locale", async ({ page }) => {
    await page.evaluate(labels => {
        document.querySelector(".cms_dialog")?.remove()
        document.documentElement.lang = "fr"
        ;(window as any).cms_text = { ...labels, cms_title: "Gérer le contenu", cms_site: "Paramètres", cms_setting_site_name: "Nom du site" }
    }, cms_text)
    await page.addScriptTag({ content: script })
    await expect(page.getByRole("dialog", { name: "Gérer le contenu", exact: true })).toBeVisible()
    await expect.poll(async () => (await sent(page, "cms_list"))[0]?.lang).toBe("fr")
    await button(page, "Paramètres").click()
    await expect(page.getByLabel("Nom du site")).toHaveValue("Example")
    expect((await sent(page, "settings_read"))[0].lang).toBe("fr")
})

test("a new entry is named, gets a starter file and saves", async ({ page }) => {
    await page.locator(".cms_body select").selectOption("blog")
    await expect(page.locator("dialog[data-value-dialog] .desk_dialog_close")).toHaveText(cms_close_icon)
    await expect(page.locator("dialog[data-value-dialog] .desk_dialog_close svg")).toHaveCount(0)
    await page.locator("dialog[data-value-dialog] input").fill("My Post")
    await button(page, "Continue").click()
    await button(page, "Save").click()
    await expect.poll(async () => (await sent(page, "cms_write"))[0]?.block.attrs.id).toBe("my-post")
    expect((await sent(page, "file_write"))[0].file).toBe("content/cms/my-post/index.md")
})
test("forms use readable names and report empty required fields", async ({ page }) => {
    await open_blog(page)
    await expect(page.locator(".cms_node > summary").first()).toHaveText("Blog Chaos")
    await expect(page.locator("option[value=cover]")).toHaveText("Cover image")
    await page.locator("label[title=name] input").fill("")
    await button(page, "Save").click()
    await expect(page.locator(".cms_error:not(:empty)")).toHaveText("This field is required.")
    expect(await sent(page, "cms_write")).toHaveLength(0)
})
test("cancelling the discard question keeps the edit", async ({ page }) => {
    await open_blog(page)
    await page.locator("label[title=name] input").fill("Changed")
    await button(page, "Close").click()
    await button(page, "Cancel").click()
    await expect(page.locator("label[title=name] input")).toHaveValue("Changed")
})
test("Markdown previews and a media file can be chosen", async ({ page }) => {
    await open_blog(page)
    await page.locator("details details > summary").click()
    await button(page, "Edit text").click()
    await expect(page.locator(".cms_preview h1")).toHaveText("Hello")
    await button(page, "Close").click()
    await page.locator("select[aria-label^='Add attribute']").first().selectOption("cover")
    await page.locator("label[title=cover]").getByRole("button", { name: "Choose file" }).click()
    await button(page, "media/a.png").click()
    await expect(page.locator("label[title=cover] input").first()).toHaveValue("/media/a.png")
})
test("a translation copies the Markdown", async ({ page }) => {
    await open_blog(page)
    await page.locator("select[aria-label='Add translation']").selectOption("ja")
    await button(page, "Save").click()
    await expect.poll(async () => (await sent(page, "file_write"))[0]?.file).toBe("content/blogs/c/index.ja.md")
})
