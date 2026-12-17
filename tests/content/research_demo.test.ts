/** The bundled demo papers stay valid and fully cross-referenced, so the sample content keeps exercising every feature. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { parse_xml } from "../../shared/content/xml.ts"
import { validate_roots } from "../../shared/content/schema.ts"
import { new_diagnostics } from "../../shared/diag.ts"
import { render_paper } from "../../shared/research/render.tsx"
import { to_html } from "../../shared/vnode/vnode.tsx"
import type { paper_source } from "../../shared/research/paper.ts"

const roots = parse_xml(readFileSync("content/projects.xml", "utf8"), "content/projects.xml")
const sources = roots.filter(node => node.tag === "project" && node.children.some(child => child.tag === "research"))
    .map((node): paper_source => ({ id: node.attrs.id, name: node.attrs.name, private: node.attrs.private === "true", node: node.children.find(child => child.tag === "research")! }))
test("sample content validates and the JAZU paper uses every research feature with no unresolved citation", () => {
    const diag = new_diagnostics(); validate_roots(roots, diag)
    assert.deepEqual(diag.errors, [])
    const missing: string[] = [], jazu = sources.find(source => source.id === "jazu")!
    const html = to_html(render_paper(jazu, { lookup: id => sources.find(source => source.id === id && !source.private), label: key => key, lang: "en", unresolved: label => missing.push(label) }))
    assert.deepEqual(missing, [])
    for (const feature of ["research_paper_running", "research_paper_abstract", "research_paper_keywords", "research_paper_equ", "<math", "research_paper_fig", "<svg", "research_paper_code", "research_paper_table", "research_paper_list", "research_paper_note", "research_paper_ref", "research_paper_contents", "research_paper_wide"]) assert(html.includes(feature), feature)
    assert(html.includes("Equation (1) #stesis"), "cross-project citation")
    assert(html.includes("{1, line 4}") && html.includes("Objectives 1.1") && html.includes("Fig. 1"))
})
