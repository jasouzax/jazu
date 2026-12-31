/** Read, change and delete a project's authored entries through private drafts. The codebase is never touched. */
import { createHash } from "node:crypto"
import { relative } from "node:path"
import { parse_xml, type xml_node } from "../../../shared/content/xml.ts"
import { load_config } from "../../../shared/config.ts"
import { project_visibilities, type Project_Settings, type Project_Settings_State, type Project_Visibility } from "../../../shared/content/project_settings.ts"
import { content_members, author_address, valid_project_author } from "../../../shared/content/project_authors.ts"
import type { Editor_Command } from "../../../shared/content/editor.ts"
import { serialize_content, portable } from "./blocks.ts"
import { splice_entry } from "./content.ts"
import { load_model } from "./validate.ts"
import type { Editor } from "./index.ts"

type Found = { file: string, source: string, index: number, node: xml_node, lang: string }
const email = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/

function visibility_of(node: xml_node): Project_Visibility {
    return node.attrs.private === "true" ? "private" : node.attrs.confidential === "true" ? "confidential" : "public"
}
function checked(value: Project_Settings | undefined): Project_Settings {
    if (!value || typeof value.name !== "string" || !value.name.trim() || value.name.length > 512) throw new Error("A project name is required")
    if (typeof value.description !== "string" || value.description.length > 65536) throw new Error("Invalid project description")
    if (typeof value.date !== "string" || !value.date.trim() || value.date.length > 64) throw new Error("A project date is required")
    if (!project_visibilities.includes(value.visibility)) throw new Error("Unknown project visibility")
    if (!Array.isArray(value.collaborators) || value.collaborators.length > 100 || value.collaborators.some(item => typeof item !== "string" || !email.test(item.trim()))) throw new Error("Collaborators must be email addresses")
    if (!Array.isArray(value.authors) || value.authors.length > 100 || value.authors.some(item => typeof item !== "string" || !valid_project_author(item.trim()))) throw new Error("Authors must be names, email addresses or Name <email> labels")
    return { ...value, authors: [...new Set(value.authors.map(item => item.trim()).filter(Boolean))], name: value.name.trim(), date: value.date.trim(), collaborators: [...new Set(value.collaborators.map(item => item.trim().toLowerCase()))] }
}

export async function project_settings(editor: Editor, input: Editor_Command): Promise<unknown> {
    const id = input.project!, config = await load_config(editor.root)
    if (!config.languages[input.lang]) throw new Error("Unknown project language")
    const draft = editor.drafts.read(editor.user(input)), found: Found[] = []
    // Sources are scanned directly because private projects never appear in the site model.
    for (const file of editor.sources(draft)) {
        const source = editor.drafts.source(file, draft)!
        parse_xml(source, file).forEach((node, index) => {
            if (node.tag === "project" && node.attrs.id === id) found.push({ file, source, index, node, lang: node.attrs.lang || config.default_language })
        })
    }
    const current = found.find(item => item.lang === input.lang)
    if (!current) throw new Error("This project has no entry in this language")
    const revision = createHash("sha256").update(JSON.stringify(found.map(item => [relative(editor.root, item.file), item.index, item.source]))).digest("hex")
    if (input.action === "settings") return {
        project: id, revision, languages: found.map(item => item.lang),
        name: current.node.attrs.name, description: current.node.attrs.description ?? "", date: current.node.attrs.date,
        visibility: [...project_visibilities].reverse().find(level => found.some(item => visibility_of(item.node) === level))!,
        collaborators: (current.node.attrs.collaborators ?? "").split(",").map(item => item.trim()).filter(Boolean),
        authors: (current.node.attrs.authors ?? "").split(",").map(item => item.trim()).filter(Boolean),
    } satisfies Project_Settings_State
    if (input.revision !== revision) throw new Error("This project changed; reload it before saving")
    const remove = input.action === "delete", value = remove ? undefined : checked(input.settings)
    const updated = new Map<string, string | null>()
    // Later entries first, so earlier entry numbers in a shared file stay valid.
    for (const item of [...found].sort((left, right) => right.index - left.index)) {
        const before = serialize_content(portable(item.node))
        if (value) {
            const attrs = item.node.attrs
            if (item === current) {
                attrs.name = value.name; attrs.date = value.date
                if (value.description) attrs.description = value.description; else delete attrs.description
            }
            // Assign in place: an unchanged attribute keeps its position, so saving the same values stays unchanged.
            for (const level of ["private", "confidential"] as const) if (value.visibility === level) attrs[level] = "true"; else delete attrs[level]
            if (attrs.members !== undefined && JSON.stringify(value.collaborators) !== JSON.stringify((attrs.collaborators || "").split(",").filter(Boolean))) {
                const members = content_members(attrs, config.owner), write = new Set(value.collaborators.map(author_address))
                const grants: Record<string, string> = {}
                for (const member of members) if (member.admin || !member.write || write.has(member.email)) grants[member.email] = member.admin || write.has(member.email) ? "rw" : "r"
                for (const email of write) grants[email] = "rw"
                attrs.members = JSON.stringify(grants)
            }
            if (value.collaborators.length) attrs.collaborators = value.collaborators.join(","); else delete attrs.collaborators
            if (value.authors.length) attrs.authors = value.authors.join(","); else delete attrs.authors
            if (serialize_content(portable(item.node)) === before) continue
        }
        const source = updated.has(item.file) ? updated.get(item.file)! : item.source
        updated.set(item.file, splice_entry(source, item.file, item.index, value ? { xml: serialize_content(portable(item.node)) } : { remove: true }))
    }
    if (!updated.size) return { unchanged: true }
    // The whole site must still load, so a change can never leave Publish broken.
    const overlay = editor.drafts.overlay(draft)
    for (const [file, text] of updated) overlay.set(file, text)
    await load_model(editor.root, overlay)
    let result: unknown
    for (const [file, text] of updated) result = editor.save(input, file, text, id, true)
    return result
}
