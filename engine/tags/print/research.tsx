/** The research paper, printed from the Overview menu. The declared <print print="overview" layout="research"/>
 * selects it; only public project/note content is read (no account, collaborators or repository data),
 * and citations only resolve to public projects in the same language.
 */
import { jsx, type child } from "../../../shared/vnode/vnode.tsx"
import type { xml_node } from "../../../shared/content/xml.ts"
import { report_warning } from "../../../shared/diag.ts"
import { where_of } from "../../../shared/content/xml.ts"
import type { paper_source } from "../../../shared/research/paper.ts"
import { render_paper, type paper_env } from "../../../shared/research/render.tsx"
import { ui_text, localize } from "../../load/model.ts"
import type { site_model } from "../../load/model.ts"
import type { render_ctx } from "../page/context.tsx"
import { scene_player, scene_timeline } from "../scene.tsx"
import { icon } from "../page/context.tsx"
import { select_print } from "./model.ts"
import { print_math } from "./math.ts"
import { to_block, note_research } from "../../../shared/research/blocks.ts"
import { note_id } from "../note.tsx"
import { render_window } from "../window.tsx"
import { resource_text } from "../../load/resources.ts"
import { mime_from_name } from "../../../shared/mime.ts"
import { content_authors, published_members } from "../../../shared/content/project_authors.ts"

export const research_print_menu = "overview"
const language = (model: site_model, project: xml_node): string => { for (let node: xml_node | null = project; node; node = node.parent) if (node.attrs.lang) return node.attrs.lang; return model.config.default_language }
export function research_source(project: xml_node): paper_source | undefined {
    const node = project.tag === "note" ? note_research(project) : project.children.find(item => item.tag === "research")
    return node ? { id: project.tag === "note" ? `notes/${note_id(project)}` : project.attrs.id, name: project.attrs.name, private: project.attrs.private === "true", node: project.tag === "note" ? { ...node, file: project.file, attrs: { ...node.attrs, kind: "note" } } : node } : undefined
}
/** Public, routed papers of one language. Notes keep a namespace distinct from project IDs. */
export function public_paper_sources(model: site_model, lang: string): paper_source[] {
    return model.objects.flatMap(node => {
        if (!["project", "note"].includes(node.tag) || language(model, node) !== lang) return []
        for (let ancestor: xml_node | null = node; ancestor; ancestor = ancestor.parent) if (ancestor.attrs.private === "true") return []
        const path = `/${node.tag}s/${node.tag === "note" ? note_id(node) : node.attrs.id}`
        if (!model.pages.some(page => page.path === path && page.lang === lang)) return []
        const source = research_source(node)
        return source ? [{ ...source, url: localize(model, lang, path) }] : []
    })
}
/** Public papers of one language, by project or namespaced note ID. */
export function public_papers(model: site_model, lang: string): (id: string) => paper_source | undefined {
    const sources = public_paper_sources(model, lang)
    return id => sources.find(source => source.id === id)
}
export function paper_labels(model: site_model, lang: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const key of ["abstract", "keywords", "contents", "references", "equations", "codes", "figures", "tables", "lists", "footnotes"]) out[`site_paper_${key}`] = ui_text(model, lang, `site_paper_${key}`)
    return out
}
function paper_for(ctx: render_ctx, anchor: string, report = true, mark = false) {
    const project = ctx.model.objects.find(node => ["project", "note"].includes(node.tag) && node.attrs.private !== "true"
        && `/${node.tag}s/${node.tag === "note" ? note_id(node) : node.attrs.id}` === ctx.page.path && language(ctx.model, node) === ctx.lang)
    const source = project && (research_source(project) ?? (mark ? { id: project.attrs.id, name: project.attrs.name, private: false, node: { ...project, tag: "research", attrs: project.tag === "note" ? { kind: "note" } : {}, text: "", parts: undefined, children: [] } } : undefined))
    if (!project || !source) return null
    const labels = paper_labels(ctx.model, ctx.lang)
    const env: paper_env = {
        window: (node, index) => render_window(ctx, { node, index, label: node.attrs.name || node.attrs.id || "", icon: node.attrs.icon || "[file]" }, 1, 1, "overview-window"),
        snapshot: (_id, node) => {
            if (node.attrs.output !== undefined && node.attrs.mode !== "edit" && node.attrs.edit !== "true") return { mime: "text/plain", text: node.attrs.output, code: false }
            const text = node.attrs.data ?? (node.attrs.path ? resource_text(ctx.model, node.attrs.path) : null)
            const mime = node.attrs.type || mime_from_name(node.attrs.path || "")
            return text !== null && text !== undefined ? { mime, text, code: node.attrs.edit === "true" || node.attrs.mode === "edit" || /(?:python|javascript|typescript|x-c|rust|json)/.test(mime) } : mime.startsWith("image/") && node.attrs.path && ctx.model.resources.has(node.attrs.path.replace(/^file:\/\//, "")) ? { mime, image: node.attrs.path.replace(/^file:\/\//, "") } : undefined
        },
        lookup: public_papers(ctx.model, ctx.lang), mark, print: !mark, math: mark ? undefined : print_math, label: key => labels[key] ?? key, lang: ctx.lang,
        unresolved: (label, node) => report && report_warning(ctx.model.diag, where_of(node), `research citation ${label} in project ${project.attrs.id} does not resolve`),
    }
    const authors = content_authors(project.attrs, ctx.model.config.owner)
    return render_paper({ ...source, authors }, env, anchor)
}
export function render_research_paper(ctx: render_ctx): child {
    const selected = select_print(ctx.model, ctx.page)
    if (!selected || (selected.attrs.layout ?? selected.attrs.name) !== "research") return null
    const paper = paper_for(ctx, "research")
    return paper && <div class="research_print" data-print-menu={research_print_menu}>{paper}</div>
}
/** The same paper as a readable, single-column view inside the Overview map (any visitor; the desk upgrades it for editors). */
export function render_research_view(ctx: render_ctx): child {
    const paper = paper_for(ctx, "research-view", false, true)
    const object = ctx.model.objects.find(node => ["project", "note"].includes(node.tag) && `/${node.tag}s/${node.tag === "note" ? note_id(node) : node.attrs.id}` === ctx.page.path && language(ctx.model, node) === ctx.lang)
    const catalog = public_paper_sources(ctx.model, ctx.lang).map(source => ({ id: source.id, name: source.name, kind: source.id.startsWith("notes/") ? "note" : "project", url: source.url, blocks: source.node.children.map(to_block) }))
    return paper && object && <div class="research_view" data-research-catalog={JSON.stringify(catalog)} data-research-project={object.tag === "note" ? note_id(object) : object.attrs.id} data-research-kind={object.tag} data-research-name={object.attrs.name} data-research-blocks={JSON.stringify(research_source(object)?.node.children.map(to_block) || [])} data-research-members={JSON.stringify(published_members(object.attrs, ctx.model.config.owner))} data-research-lang={ctx.lang}>{paper}{object.tag === "note" && object.children.some(node => node.tag === "scene") ? <div data-note-presentation=""><button type="button" class="note_video_toggle needs_js" data-note-video-toggle="" aria-label={ui_text(ctx.model, ctx.lang, "note_media")} aria-pressed="false"><span class="desk_files_icon" aria-hidden="true">{icon(ctx, "[video]")}</span></button>{scene_player(ctx, scene_timeline(ctx, object), true)}</div> : null}</div>
}
