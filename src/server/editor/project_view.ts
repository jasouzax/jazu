/** The read-only page of a private project, rendered on the Editor node for its owner and collaborators.
 * Nothing about it is ever built into the static site. */
import { existsSync, readFileSync } from "node:fs"
import { parse_xml, type xml_node } from "../../../shared/content/xml.ts"
import { load_config } from "../../../shared/config.ts"
import { render_paper } from "../../../shared/research/render.tsx"
import { research_paper_css, research_screen_css } from "../../../shared/research/style.ts"
import { to_html } from "../../../shared/vnode/vnode.tsx"
import { content_objects } from "./content.ts"
import { content_authors, member_access } from "../../../shared/content/project_authors.ts"
import type { Editor_Command } from "../../../shared/content/editor.ts"
import { escape_xml } from "./blocks.ts"
import type { Editor } from "./index.ts"

/** One message for missing, public and forbidden projects, so a refusal reveals nothing. */
const unavailable = "This project is not available"

export async function project_view(editor: Editor, input: Editor_Command): Promise<{ html: string }> {
    const config = await load_config(editor.root), domain = new URL(config.base_url).hostname
    const lang = input.lang && Object.hasOwn(config.languages, input.lang) ? input.lang : config.default_language
    const found: { node: xml_node, lang?: string }[] = []
    // Published files only: another person's unpublished drafts are never shown.
    for (const file of editor.sources(editor.drafts.read(editor.user(input)))) {
        if (!existsSync(file)) continue
        for (const entry of content_objects(parse_xml(readFileSync(file, "utf8"), file))) if (entry.node.tag === (input.kind || "project") && entry.id === input.project) found.push(entry)
    }
    const in_language = (value: string) => found.find(entry => (entry.lang || config.default_language) === value)?.node
    const project = in_language(lang) ?? in_language(config.default_language)
    const allowed = input.resource ? input.resource.project === input.project && input.resource.subject === input.editor_user && input.resource.read
        : !input.viewer || !!project && member_access(project.attrs, input.viewer, domain)
    if (!project || project.attrs.private !== "true" || !allowed) throw new Error(unavailable)
    const research = project.children.find(node => node.tag === "research") ?? { ...project, tag: "research", attrs: {}, text: "", parts: undefined, children: [] }
    if (input.kind === "note") research.attrs = { ...research.attrs, kind: "note" }
    const labels = config.languages[lang] as unknown as Record<string, string>
    const paper = to_html(render_paper({ id: project.attrs.id, name: project.attrs.name, private: true, node: research, authors: content_authors(project.attrs, config.owner) },
        { lookup: () => undefined, label: key => labels[key] ?? key, lang }, "research-view"))
    return { html: `<!doctype html><html lang="${escape_xml(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape_xml(project.attrs.name)}</title><style>body{margin:0 auto;max-width:52rem;padding:1.5rem;font:16px/1.5 serif}${research_paper_css}${research_screen_css}</style></head><body><main class="research_view">${paper}</main></body></html>` }
}

/** Private projects have no page to open them from, so the owner gets their names here. Owner drafts count. */
export async function private_projects(editor: Editor, input: Editor_Command): Promise<{ projects: { id: string, name: string }[] }> {
    const config = await load_config(editor.root), draft = editor.drafts.read(editor.user(input)), found = new Map<string, string>()
    for (const file of editor.sources(draft)) {
        for (const node of parse_xml(editor.drafts.source(file, draft)!, file)) {
            if (node.tag !== "project" || node.attrs.private !== "true") continue
            if (!found.has(node.attrs.id) || (node.attrs.lang || config.default_language) === input.lang) found.set(node.attrs.id, node.attrs.name)
        }
    }
    return { projects: [...found].map(([id, name]) => ({ id, name })).sort((left, right) => left.id.localeCompare(right.id)) }
}
