/** The research paper, printed from the Overview menu. The declared <print print="overview" layout="research"/>
 * selects it; only authored research of public projects is read (no account, collaborators or repository data),
 * and citations only resolve to public projects in the same language.
 */
import { jsx, type child } from "../../../shared/vnode/vnode.tsx"
import type { xml_node } from "../../../shared/content/xml.ts"
import { report_warning } from "../../../shared/diag.ts"
import { where_of } from "../../../shared/content/xml.ts"
import type { paper_source } from "../../../shared/research/paper.ts"
import { render_paper, type paper_env } from "../../../shared/research/render.tsx"
import { ui_text } from "../../load/model.ts"
import type { site_model } from "../../load/model.ts"
import type { render_ctx } from "../page/context.tsx"
import { select_menu_print } from "./model.ts"
import { print_math } from "./math.ts"
import { public_authors } from "../../../shared/content/project_authors.ts"

export const research_print_menu = "overview"
const language = (model: site_model, project: xml_node) => project.attrs.lang ?? model.config.default_language
export function research_source(project: xml_node): paper_source | undefined {
    const node = project.children.find(item => item.tag === "research")
    return node ? { id: project.attrs.id, name: project.attrs.name, private: project.attrs.private === "true", node } : undefined
}
/** Public papers of one language, by project id. */
export function public_papers(model: site_model, lang: string): (id: string) => paper_source | undefined {
    return id => {
        const project = model.objects.find(node => node.tag === "project" && node.attrs.id === id && node.attrs.private !== "true" && language(model, node) === lang)
        return project && research_source(project)
    }
}
export function paper_labels(model: site_model, lang: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const key of ["abstract", "keywords", "contents", "references", "equations", "codes", "figures", "tables", "lists", "footnotes"]) out[`site_paper_${key}`] = ui_text(model, lang, `site_paper_${key}`)
    return out
}
function paper_for(ctx: render_ctx, anchor: string, report = true, mark = false) {
    const project = ctx.model.objects.find(node => node.tag === "project" && node.attrs.private !== "true"
        && `/projects/${node.attrs.id}` === ctx.page.path && language(ctx.model, node) === ctx.lang)
    const source = project && (research_source(project) ?? (mark ? { id: project.attrs.id, name: project.attrs.name, private: false, node: { ...project, tag: "research", attrs: {}, text: "", parts: undefined, children: [] } } : undefined))
    if (!project || !source) return null
    const labels = paper_labels(ctx.model, ctx.lang)
    const env: paper_env = {
        lookup: public_papers(ctx.model, ctx.lang), mark, print: !mark, math: mark ? undefined : print_math, label: key => labels[key] ?? key, lang: ctx.lang,
        unresolved: (label, node) => report && report_warning(ctx.model.diag, where_of(node), `research citation ${label} in project ${project.attrs.id} does not resolve`),
    }
    const authors = public_authors(project.attrs, new URL(ctx.model.config.base_url).hostname)
    return render_paper({ ...source, authors }, env, anchor)
}
export function render_research_paper(ctx: render_ctx): child {
    const selected = select_menu_print(ctx.model, ctx.lang, research_print_menu)
    if (!selected || (selected.attrs.layout ?? selected.attrs.name) !== "research") return null
    const paper = paper_for(ctx, "research")
    return paper && <div class="research_print" data-print-menu={research_print_menu}>{paper}</div>
}
/** The same paper as a readable, single-column view inside the Overview map (any visitor; the desk upgrades it for editors). */
export function render_research_view(ctx: render_ctx): child {
    const paper = paper_for(ctx, "research-view", false, true)
    return paper && <div class="research_view" data-research-project={ctx.page.path.slice("/projects/".length)} data-research-lang={ctx.lang}>{paper}</div>
}
