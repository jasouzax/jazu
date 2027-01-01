import test from "node:test"
import assert from "node:assert/strict"
import { parse_xml } from "../../../shared/content/xml.ts"
import { render_paper, type paper_env } from "../../../shared/research/render.tsx"
import { to_html } from "../../../shared/vnode/vnode.tsx"
import type { paper_source } from "../../../shared/research/paper.ts"
import { build_paper, cite_text, resolve_cite } from "../../../shared/research/paper.ts"

const labels: Record<string, string> = { site_paper_abstract: "Abstract", site_paper_keywords: "Keywords", site_paper_contents: "List of Contents", site_paper_references: "References", site_paper_equations: "Equations", site_paper_codes: "Codes", site_paper_figures: "Figures", site_paper_tables: "Tables", site_paper_lists: "Lists", site_paper_footnotes: "Footnotes" }
export const source_of = (id: string, research: string, options: { private?: boolean, name?: string } = {}): paper_source => {
    const root = parse_xml(`<project id="${id}" name="x" date="2026">${research}</project>`, `${id}.xml`)[0]
    return { id, name: options.name ?? "A Universal Framework", private: options.private ?? false, node: root.children.find(child => child.tag === "research")! }
}
export const env_of = (others: paper_source[] = [], missing: string[] = []): paper_env => ({ lookup: id => others.find(other => other.id === id), label: key => labels[key] ?? key, lang: "en", unresolved: label => missing.push(label) })
const html = (source: paper_source, env = env_of()) => to_html(render_paper(source, env))

test("citation captions use identifiers and names, including nested note targets", () => {
    const source = source_of("sample", '<research><point name="Body"><fig id="f" name="Flowchart"><map/></fig><table id="t" name="Results"/><equ id="e" name="Mass to Energy">E=mc^2</equ><table id="blank"/><equ id="unnamed">x</equ></point></research>')
    const paper = build_paper(source)
    const show = (id: string, prefix = true) => cite_text({ paper, entry: paper.by_id.get(id), foreign: false }, { caption: "true", ...(prefix ? { prefix: "true" } : {}) })
    assert.equal(show("f"), "Fig 1: Flowchart")
    assert.equal(show("t"), "I: Results")
    assert.equal(show("e"), "(1) Mass to Energy")
    assert.equal(show("blank"), "Table II")
    assert.equal(show("unnamed"), "Equation (2)")
    assert.equal(show("f", false), "1: Flowchart")
    const other = { ...source, id: "notes/course/lesson", url: "/notes/course/lesson" }
    assert.equal(resolve_cite(paper, "notes/course/lesson#e", id => id === other.id ? other : undefined).ok, true)
})

test("blockquotes share inline rendering and an empty editing catalog exposes References", () => {
    const source = source_of("sample", '<research><point name="Body"><blockquote>A <b>quoted</b> thought.</blockquote></point></research>')
    assert.match(html(source), /<blockquote class="research_paper_quote">A <b>quoted<\/b> thought\.<\/blockquote>/)
    assert(!html(source).includes('data-catalog-kind="ref"'))
    assert(html(source, { ...env_of(), live: true, editing: true }).includes('data-catalog-kind="ref"'))
})

const J122 = source_of("j122", `<research>
  <header>J122 : Jasouza / <u>Paper</u></header>
  <abstract><p>High level summary.</p></abstract>
  <keywords>Universal Framework, LaTeX</keywords>
  <point name="Introduction">
    <p>Frames the project with <cite ref="ref_manual" prefix="true"/>.</p>
    <point name="The History"><p>Modified<note id="dev" prefix="Note">pivot occurred</note> later.</p></point>
    <point name="Core Premise"><p>Efficiency:</p><equ id="eq_eff" name="Documentation Efficiency Ratio">\\eta = \\frac{V}{F}</equ><p>See <cite ref="eq_eff"/> and <equ>b^2-4ac</equ>.</p></point>
    <point name="Objectives">
      <ol id="objs" name="Primary Research Objectives" prefix="Objectives"><li>Create<ol><li>Enforce</li><li id="dec">Decimal</li></ol></li><li>Extend</li></ol>
      <p>As established by <cite ref="objs:dec" prefix="true"/> and <cite ref="objs:1.2"/>.</p>
    </point>
  </point>
  <point name="Framework"><point name="Design">
    <fig id="arch" name="Integration"><map><node id="a" name="LaTeX" x="0" y="0"/><node id="b" name="Java" x="200" y="0"/><edge from="a" to="b" text="shell"/></map></fig>
    <code id="qsort" name="Quicksort"><line>procedure QUICKSORT</line><line id="part" indent="1">q = PARTITION</line></code>
    <p>Shown in <cite ref="qsort" prefix="true"/> at <cite ref="qsort:part" at="line 2"/> and <cite ref="arch" prefix="true"/>.</p>
  </point></point>
  <point name="Results"><table id="t" name="Comparison"><tr><th>Metric</th><th>Value</th></tr><tr><td>Adaptability</td><td align="right">High</td></tr></table><p><cite ref="t" prefix="true"/></p><p>Reference<ref id="ref_manual" prefix="Reference">Jasouza Manual, 2026</ref>.</p></point>
</research>`)

test("renders the paper outline with Roman and lettered numbering and real headings", () => {
    const out = html(J122)
    assert.match(out, /<h1 id="research-title">A Universal Framework<\/h1>/)
    assert.match(out, /<h2[^>]*><span class="research_paper_number">I\.<\/span><span>Introduction<\/span><\/h2>/)
    assert.match(out, /<h3[^>]*><span class="research_paper_number">B\.<\/span><span>Core Premise<\/span>/)
    assert.match(out, /<h2[^>]*><span class="research_paper_number">II\.<\/span><span>Framework<\/span>/)
    assert.match(out, /<h2[^>]*><span class="research_paper_number">IV\.<\/span><span>List of Contents<\/span>/)
    assert.match(out, /class="research_paper_running">J122 : Jasouza \/ <u>Paper<\/u>/)
    assert.match(out, /<b><i>Abstract—<\/i> High level summary\.<\/b>/)
})
test("only the first paragraph of the first section is the drop-cap lead", () => {
    assert.equal(html(J122).match(/research_paper_lead/g)?.length, 1)
})
test("numbers and cites follow citation.sty", () => {
    const out = html(J122)
    assert.match(out, /Reference \[1\]/)
    assert.match(out, /Equation \(1\)|\(1\)<\/a>/)
    assert.match(out, /Objectives 1\.2/)
    assert.match(out, /Algorithm \{1\}/)
    assert.match(out, /\{1, line 2\}/)
    assert.match(out, /Fig\. 1/)
    assert.match(out, /TABLE I/)
    assert.match(out, /<sub>a<\/sub>/)
})
test("inline equations are MathML and block equations are numbered", () => {
    const out = html(J122)
    assert.match(out, /<span class="research_paper_math"><math[^>]*>.*b.*<\/math>/)
    assert.match(out, /research_paper_equ_label">\(1\)</)
})
test("list of contents catalogs entities and embeds a map figure as svg", () => {
    const out = html(J122)
    for (const name of ["References", "Equations", "Codes", "Figures", "Tables", "Lists", "Footnotes"]) assert.match(out, new RegExp(`<span>${name}</span>`))
    assert.match(out, /Objectives: Primary Research Objectives/)
    assert.match(out, /<svg class="research_paper_diagram"/)
    assert.match(out, /<line x1=/)
})
test("an empty research renders only the title and an unfinished paper has no list of contents", () => {
    const out = html(source_of("p", "<research/>"))
    assert.doesNotMatch(out, /research_paper_abstract|research_paper_running|research_paper_contents/)
})
test("cross-project cites resolve by project id and hide private targets from public papers", () => {
    const other = source_of("j122x", `<research><point name="I"><equ id="eq" name="E">x</equ></point></research>`)
    const secret = source_of("hidden", `<research><point name="I"><equ id="eq" name="E">x</equ></point></research>`, { private: true })
    const missing: string[] = []
    const citing = (id: string, priv: boolean) => source_of(id, `<research><point name="I"><p><cite ref="j122x#eq" prefix="true"/> <cite ref="hidden#eq"/> <cite ref="j122x#nope"/> <cite ref="nobody#eq"/> <cite ref="oops"/></p></point></research>`, { private: priv })
    const out = html(citing("pub", false), env_of([other, secret], missing))
    assert.match(out, /Equation \(1\) #j122x/)
    assert.deepEqual(missing, ["[?]", "[?:j122x#nope]", "[?]", "[?:oops]"])
    assert.doesNotMatch(out, /hidden/)
    assert.match(html(citing("priv", true), env_of([other, secret])), /<span class="research_paper_cite">\(1\) #hidden<\/span>/)
})

import { parseHTML } from "linkedom"
import { block_xml, blocks_source, templates, xml_blocks, block_kinds } from "../../../shared/research/blocks.ts"

test("live mode tags every editable block with its path in the XML tree and print mode tags none", () => {
    const live = { ...env_of(), live: true }
    const { document } = parseHTML(to_html(render_paper(J122, live)))
    const paths = [...document.querySelectorAll("[data-block]")].map(node => node.getAttribute("data-block"))
    assert(paths.includes("0") && paths.includes("1") && paths.includes("2") && paths.includes("3"))
    assert(paths.includes("3.0") && paths.includes("3.1") && paths.includes("3.3.0"), paths.join())
    assert.equal(parseHTML(to_html(render_paper(J122, env_of()))).document.querySelectorAll("[data-block]").length, 0)
    const root = J122.node
    assert.equal(root.children[3].tag, "point"); assert.equal(root.children[3].children[3].children[0].tag, "ol")
})
test("blocks keep mixed content order through XML text and every starter template is valid", () => {
    const [block] = xml_blocks('<p>One <b>two</b> three <cite ref="e"/> four</p>')
    assert.equal(block_xml(block), '<p>One <b>two</b> three <cite ref="e"/> four</p>')
    assert.equal(block_xml(xml_blocks('<equ id="a">x &lt; y</equ>')[0]), '<equ id="a">x &lt; y</equ>')
    assert.throws(() => xml_blocks("<p>unclosed"))
    for (const kind of block_kinds) {
        const source = blocks_source("t", "T", [{ tag: "point", attrs: { name: "S" }, text: "", children: xml_blocks(templates[kind]) }])
        assert.doesNotMatch(to_html(render_paper(source, env_of())), /research_paper_missing/, kind)
    }
})

import { point_paths, point_summary } from "../../../shared/research/paper.ts"
test("marked views tag every block and the contents with sync paths, and only live mode adds editable block paths", () => {
    const marked = parseHTML(to_html(render_paper(J122, { ...env_of(), mark: true }))).document
    const sync = [...marked.querySelectorAll("[data-sync]")].map(node => node.getAttribute("data-sync")!)
    assert(sync.includes("3") && sync.includes("3.1") && sync.includes("3.3.0") && sync.includes("c") && sync.some(path => /^c\.\d+$/.test(path)))
    assert.equal(marked.querySelectorAll("[data-block]").length, 0)
    const live = parseHTML(to_html(render_paper(J122, { ...env_of(), live: true }))).document
    assert(live.querySelector('[data-sync="c"]') && !live.querySelector('[data-block="c"]'), "contents rows are highlightable but never editable")
    assert.equal(parseHTML(to_html(render_paper(J122, env_of()))).document.querySelectorAll("[data-sync]").length, 0)
})
test("outline paths match the rendered block paths and summaries are one short line", () => {
    const paths = point_paths(J122.node), intro = J122.node.children[3]
    assert.equal(paths.get(intro), "3"); assert.equal(paths.get(intro.children[1]), "3.1")
    const rendered = parseHTML(to_html(render_paper(J122, { ...env_of(), mark: true }))).document
    for (const path of paths.values()) assert(rendered.querySelector(`h2[data-sync="${path}"], h3[data-sync="${path}"]`), path)
    assert.match(point_summary(intro), /^Frames the project/)
    assert.doesNotMatch(point_summary(source_of("s", `<research><point name="L"><p>${"word ".repeat(80)}</p></point></research>`).node.children[0]), /\n/)
    assert(point_summary(source_of("s", `<research><point name="L"><p>${"word ".repeat(80)}</p></point></research>`).node.children[0]).length <= 90)
    assert.equal(point_summary(source_of("s", `<research><point name="E"><equ id="e" name="Efficiency">x</equ></point></research>`).node.children[0]), "Equation: Efficiency")
    assert.equal(point_summary(source_of("s", `<research><point name="E"/></research>`).node.children[0]), "")
})
