/** Build a synthetic note with the production renderer under the project TSX loader. No authored files are written. */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseHTML } from "linkedom"
import { load_config } from "../../shared/config.ts"
import { new_diagnostics, fail_on_errors } from "../../shared/diag.ts"
import { load_site } from "../../engine/load/model.ts"
import { render_page, type page_assets } from "../../engine/tags/page.tsx"
import { emit_page_styles } from "../../engine/style/page.tsx"
import { to_block } from "../../shared/research/blocks.ts"
import type { Content_Member } from "../../shared/content/project_authors.ts"
import type { Content_Block } from "../../shared/content/editor.ts"

    const config = await load_config(process.cwd()), admin = config.owner.email
    const grants = { [admin]: "rw", "reader@external.com": "r" }
    const escaped = JSON.stringify(grants).replaceAll('"', "&quot;")
    const xml = `<note id="overview-fixture" name="Interactive note" lang="en" admin="${admin}" members="${escaped}" authors="Jane Reader &lt;reader@external.com&gt;"><research kind="note"><p>A free-form tutorial.</p><window id="source" type="text/x-python" data="print('Published')" mode="edit" head="false"/><window id="output" type="text/plain" data="Published output" mode="read" head="false"/><window id="scratch" type="text/plain" data="Standalone scratch"/><code id="algorithm" window="source" name="Python example"><line>Published fallback</line></code><fig id="output-figure" window="output" name="Output"/><window id="live-output" split="1" mode="read" head="false" autorun="save" output="PRECOMPUTED_OUTPUT"/><fig id="live-figure" window="live-output" name="Live output"/></research></note>`
    const catalog_xml = xml + '<note id="overview-other" name="Citation source note" lang="en"><research kind="note"><ol id="steps" name="Steps"><li>First step<ol><li>Nested step</li></ol></li></ol></research></note>'
    const diag = new_diagnostics(), model = load_site(process.cwd(), config, diag, new Date("2026-12-31"), "production", false, new Map([[join(process.cwd(), "content/overview-fixture.xml"), catalog_xml]]))
    fail_on_errors(diag)
    const object = model.objects.find(node => node.tag === "note" && node.attrs.id === "overview-fixture")!, target = model.pages.find(page => page.path === "/notes/overview-fixture" && page.lang === "en")!
    let blocks: Content_Block[] = object.children.find(node => node.tag === "research")!.children.map(to_block)
    let members: Content_Member[] = [{ email: admin, name: config.owner.name, write: true, admin: true }, { email: "reader@external.com", name: "Jane Reader", write: false }]
    const published = JSON.parse(readFileSync("dist/index.json", "utf8")), document = parseHTML(readFileSync("dist/index.html", "utf8")).document
    const root_url = (value: string) => "/" + value.replace(/^\.\//, "").replace(/^\//, "")
    const runtime = document.querySelector("script[data-theme-switch]")!
    const themes: page_assets["themes"] = {}
    for (const name of Object.keys(published.theme_styles)) themes[name] = { name, label: name, css: published.theme_styles[name], fonts: [...document.querySelectorAll('link[as="font"]')].map(link => root_url(link.getAttribute("href")!)), js: name === config.default_theme ? root_url([...document.querySelectorAll("script[src]")].find(script => script.getAttribute("src")?.includes(`/themes/${name}/`))!.getAttribute("src")!) : null, colors: ["#ffffff", "#111827"], background: name }
    const styles = emit_page_styles(model, new Map()).get(target) || []
    const assets: page_assets = { themes, inline_css: document.getElementById("layout_css")!.textContent!, layout_style: published.layout_style, runtime_page: root_url(runtime.getAttribute("src")!), runtime_theme_switch: root_url(runtime.getAttribute("data-theme-switch")!), runtime_desk_shell: root_url(runtime.getAttribute("data-desk-shell")!), boot_script: [...document.querySelectorAll("head > script")].find(script => !script.hasAttribute("src") && !script.hasAttribute("type"))!.textContent!, nav_index: "/assets/nav_index.json", page_styles: new Map([[target, styles]]) }
    const html = render_page(model, target, assets, { expertise: null }).html

console.log(JSON.stringify({ html, blocks, members, admin, owner_name: config.owner.name }))
