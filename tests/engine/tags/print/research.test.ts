/** The Overview menu prints as a research paper: declared per menu, public-only, same language, citations by project id. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { parseHTML } from "linkedom"
import { parse_xml } from "../../../../shared/content/xml.ts"
import { to_html, serialize, deserialize } from "../../../../shared/vnode/vnode.tsx"
import { load_config } from "../../../../shared/config.ts"
import { new_diagnostics } from "../../../../shared/diag.ts"
import type { site_model, page } from "../../../../engine/load/model.ts"
import { render_research_paper } from "../../../../engine/tags/print/research.tsx"
import { site_map } from "../../../../engine/tags/sites.tsx"
import { select_print } from "../../../../engine/tags/print/model.ts"
import { research_print_css } from "../../../../engine/style/print/research.ts"
import { render_window_body } from "../../../../engine/tags/window.tsx"

const config = await load_config(process.cwd())
const declared = '<print name="research" lang="*" layout="research" size="a4" print="overview"/>'
function context(xml: string, lang = "en", prints = declared, id = "example") {
    const model = { config, objects: parse_xml(xml, "research.xml"), prints: parse_xml(prints, "print.xml"), diag: new_diagnostics() } as unknown as site_model
    model.pages = model.objects.filter(node => ["project", "note"].includes(node.tag)).map(node => ({ path: `/${node.tag}s/${node.attrs.id}`, lang: node.attrs.lang || config.default_language, node } as page))
    const page = { path: `/projects/${id}`, lang, node: { attrs: { id } } } as unknown as page
    return { model, page, lang, expertise: null }
}
const paper = `<project id="example" name="Authored title" date="Apr 2026" repo="secret-repo" collaborators="secret@example.com"><research>
  <header>J1 : Me / <u>Paper</u></header><abstract><p>Summary &lt;script&gt;</p></abstract><keywords>a, b</keywords>
  <point name="Intro"><p>Opening <cite ref="e" prefix="true"/> <note id="n" prefix="Note">Aside</note></p><equ id="e" name="Efficiency">x^2</equ>
    <point name="Deep"><p>Deep text</p></point></point></research></project>`

test("the Overview print renders headings, numbers and serializes into SPA payloads", () => {
    const ctx = context(paper)
    const tree = render_research_paper(ctx), html = to_html(tree)
    assert.equal(to_html(deserialize(serialize(tree))), html)
    const { document } = parseHTML(html)
    assert.equal(document.querySelector("h1")?.textContent, "Authored title")
    assert.deepEqual([...document.querySelectorAll("h2,h3")].map(node => node.textContent), ["I.Intro", "A.Deep", "II.List of Contents", "A.Equations", "B.Footnotes"])
    assert(html.includes("Equation (1)") && html.includes("Deep text") && html.includes("<math"))
    assert(!html.includes("secret-repo") && !html.includes("secret@example.com"))
    assert.equal(document.querySelector("script"), null)
    assert(document.querySelector(".research_math_svg svg path"), "static equations carry vector glyphs for WeasyPrint")
    assert.equal(document.querySelector(".research_math_svg use"), null, "formulas never depend on an external glyph cache")
    assert(document.querySelector('style[media="print"]')?.textContent.includes("@top-left"))
    assert.equal(document.querySelector(".research_print")?.getAttribute("data-print-menu"), "overview")
})
test("a project page without its own print uses the declared Overview layout", () => {
    const ctx = context(paper)
    assert.equal(select_print(ctx.model, ctx.page)?.attrs.name, "research")
    assert.equal(select_print(context(paper, "en", '<print name="research" layout="research"/>').model, ctx.page), undefined)
})

test("note Overviews print free-form content and preserve an explicit book selection", () => {
    const ctx = context('<note id="example" name="Tutorial"><research kind="note"><p>Root paragraph</p></research></note>', "en", `${declared}<print name="book" layout="book"/>`)
    ctx.page.path = "/notes/example"
    assert.match(to_html(render_research_paper(ctx)), /Root paragraph/)
    assert.equal(select_print(ctx.model, ctx.page)?.attrs.name, "research")
    ctx.page.node.attrs.print = "book"
    assert.equal(select_print(ctx.model, ctx.page)?.attrs.name, "book")
    assert.equal(render_research_paper(ctx), null)
})

test("static window modes preserve the existing text editor and reader snapshots", () => {
    const ctx = context(paper)
    const render = (mode: string) => to_html(render_window_body(ctx, { node: parse_xml(`<window type="text/markdown" ${mode} data="# Published source"/>`, "window.xml")[0], index: 0, label: "Source", icon: "" }))
    assert.equal(render('mode="edit"'), render('edit="true"'))
    assert.equal(render('mode="read"'), render('view="true"'))
    assert.match(render('mode="read"'), /<h1/)
    assert.doesNotMatch(render('mode="edit"'), /<h1/)
})
test("printing requires a declaration for the overview menu, a public project and the exact language", () => {
    const xml = '<project id="example" lang="en" name="English only" date="2026"><research><point name="Intro"><p>Published</p></point></research></project>'
    assert.equal(render_research_paper(context(xml, "en", '<print name="research" lang="*" layout="research"/>')), null)
    assert.equal(render_research_paper(context(xml, "en", '<print name="research" lang="*" layout="research" print="note"/>')), null)
    assert.equal(render_research_paper(context(xml, "ja")), null)
    assert.equal(render_research_paper(context(xml.replace('id="example"', 'id="example" private="true"'))), null)
    assert.equal(render_research_paper(context(xml.replace(/<research>.*<\/research>/, ""))), null)
    assert(to_html(render_research_paper(context(xml.replace('lang="en"', 'lang="ja"'), "ja"))).includes("概要") === false)
})
test("an empty <research/> prints only a titled page: header, abstract and keywords are all optional", () => {
    const html = to_html(render_research_paper(context('<project id="example" name="Blank" date="2026"><research/></project>')))
    assert(html.includes("<h1") && !html.includes("research_paper_running") && !html.includes("research_paper_abstract") && !html.includes("research_paper_contents"))
})
test("citations resolve across public projects of the same language and never reveal private ones", () => {
    const xml = `${paper.replace("</project>", "").replace('<cite ref="e" prefix="true"/>', '<cite ref="other#eq" prefix="true"/> <cite ref="secret#eq"/> <cite ref="other#gone"/>')}</project>
      <project id="other" name="Other" date="2026"><research><point name="O"><equ id="eq" name="E">y</equ></point></research></project>
      <project id="secret" private="true" name="Hidden title" date="2026"><research><point name="S"><equ id="eq" name="E">y</equ></point></research></project>
      <project id="foreign" lang="ja" name="Foreign" date="2026"><research><point name="F"><equ id="eq" name="E">y</equ></point></research></project>`
    const ctx = context(xml), html = to_html(render_research_paper(ctx))
    assert(html.includes("Equation (1) #other"))
    assert(!html.includes("secret") && !html.includes("Hidden title"))
    assert(html.includes("[?]") && html.includes("[?:other#gone]"))
    assert.equal(ctx.model.diag.warnings.length, 2)
    assert(!ctx.model.diag.warnings.join("\n").includes("secret"))
})
test("paper size accepts supported formats without interpolating arbitrary CSS and prints only for the Overview menu", () => {
    assert.match(research_print_css("letter"), /size: letter;/)
    assert.match(research_print_css("A5"), /size: A5;/)
    assert.match(research_print_css("x;}body{display:none"), /size: A4;/)
    assert(!research_print_css("x;}body{display:none").includes("x;}"))
    const a4 = research_print_css("a4")
    assert.match(a4, /margin: 19mm 13mm 43mm 13mm/)
    assert.match(a4, /column-count: 2; column-gap: 5\.1mm/)
    assert.match(a4, /\[data-print-menu="overview"\]/)
    assert.match(a4, /\[data-print-default="overview"\]:not\(\[data-print-menu\]\)/)
    assert.match(a4, /body > :not\(main\)/)
})
import { render_map } from "../../../../engine/tags/map.tsx"
test("the project body carries the readable paper once and keeps print anchors separate", () => {
    const ctx = context(paper), map = { tag: "map", attrs: { kind: "overview" }, children: [], text: "" } as unknown as import("../../../../shared/content/xml.ts").xml_node
    const html = to_html(site_map(ctx, null))
    assert(html.includes('class="research_view"') && html.includes('data-research-project="example"') && html.includes("research-view-"))
    assert(!to_html(render_map(ctx, map)).includes("research_view"), "menu metadata must not duplicate the main paper")
    assert(!html.includes('id="research-title"'), "print and view anchors must not collide")
    const hidden = context(paper.replace('id="example"', 'id="example" private="true"'))
    assert(!to_html(render_map(hidden as never, map)).includes("research_view"))
    assert(!to_html(render_map(ctx as never, { ...map, attrs: { kind: "files" } } as never)).includes("research_view"))
})


test("project Sites bodies contain one indexable outline, including projects without research or print declarations", () => {
    for (const xml of [paper, paper.replace(/<research>[\s\S]*<\/research>/, "")]) {
        const ctx = context(xml, "en", "")
        const tree = site_map(ctx, "Previous hero body"), html = to_html(tree)
        const { document } = parseHTML(html)
        assert(document.querySelector(".desk_site_map[data-site-outline] > .research_view h1"))
        assert.equal(document.querySelectorAll(".research_view").length, 1)
        assert(!html.includes("Previous hero body"))
        assert.equal(to_html(deserialize(serialize(tree))), html)
    }
    assert(!to_html(site_map(context(paper.replace('id="example"', 'id="example" private="true"')), "Private summary")).includes("Opening"))
})
