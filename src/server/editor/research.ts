/** Overview source transactions for projects and notes. Published grants authorize each collaborator operation. */
import { readFileSync, existsSync } from "node:fs"
import { createHash } from "node:crypto"
import { parse_xml, type xml_node } from "../../../shared/content/xml.ts"
import { validate_roots } from "../../../shared/content/schema.ts"
import { new_diagnostics, fail_on_errors } from "../../../shared/diag.ts"
import { load_config } from "../../../shared/config.ts"
import { content_members, content_authors, member_access, author_address } from "../../../shared/content/project_authors.ts"
import { content_file } from "../../../engine/load/resources.ts"
import { paper_windows } from "../../../shared/research/window.ts"
import { note_research } from "../../../shared/research/blocks.ts"
import { content_objects } from "./content.ts"
import { check_block, portable, serialize_content } from "./blocks.ts"
import type { Editor_Command } from "../../../shared/content/editor.ts"
import type { Editor } from "./index.ts"
const revision = (source: string) => createHash("sha256").update(source).digest("hex")
export async function research_command(editor: Editor, input: Editor_Command): Promise<unknown> {
    const kind = input.kind || "project", id = input.project
    if (!["project", "note"].includes(kind) || typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*$/.test(id) || kind === "project" && id.includes("/")) throw new Error("Invalid Overview identity")
    if (input.actor !== undefined && (typeof input.actor !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(author_address(input.actor)))) throw new Error("Invalid editor identity")
    const config = await load_config(editor.root), lang = input.lang
    if (!Object.hasOwn(config.languages, lang)) throw new Error("Unknown Overview language")
    const draft = editor.drafts.read(editor.user(input)), matches: { node: xml_node, id: string, lang?: string, file: string, source: string, roots: xml_node[] }[] = []
    for (const file of editor.sources(draft)) {
        const source = editor.drafts.source(file, draft)!, roots = parse_xml(source, file)
        for (const entry of content_objects(roots)) if (entry.node.tag === kind && entry.id === id) matches.push({ ...entry, file, source, roots })
    }
    const target = matches.find(entry => (entry.lang || config.default_language) === lang)
    if (!target) throw new Error("This Overview is not available")
    // A collaborator's old draft cannot reinstate a grant removed from the published source.
    const published = existsSync(target.file) ? content_objects(parse_xml(readFileSync(target.file, "utf8"), target.file)).find(entry => entry.node.tag === kind && entry.id === id && (entry.lang || config.default_language) === lang)?.node : undefined
    const administrator = input.administrator || { email: config.owner.email, name: config.owner.name }
    const policy = input.actor ? published?.attrs : target.node.attrs
    const allowed = (write: boolean) => input.resource ? kind === "project" && input.resource.project === id && (write ? input.resource.write : input.resource.read) : !input.actor || !!policy && member_access(policy, input.viewer || { email: input.actor, account: false }, new URL(config.base_url).hostname, write)
    if (!allowed(input.action === "edit")) { if (input.action === "read") return { editable: false, reason: "Overview access is not granted" }; throw new Error("Overview access is not granted") }
    const current_revision = revision(JSON.stringify(matches.map(match => [match.file, match.id, match.source])))
    const authored = target.node.children.find(node => node.tag === "research"), root = kind === "note" ? note_research(target.node) : authored
    const members = content_members(target.node.attrs, administrator)
    const resource_paths: Record<string, string> = {}
    if (input.action === "read" && root) {
        const model = await editor.model(input)
        for (const window of paper_windows(root)) if (window.attrs.path) {
            const file = content_file(model.content_dir, window.attrs.path, target.file)
            const published = file && [...model.resources].find(([, source]) => source === file)?.[0]
            if (published) resource_paths[window.attrs.path] = published
        }
    }
    if (input.action === "read") return { resource_paths, editable: allowed(true), revision: current_revision, name: target.node.attrs.name, kind, members, visibility: target.node.attrs.private === "true" ? "private" : "public", authors: content_authors(target.node.attrs, administrator), blocks: root?.children.map(portable) || [] }
    if (input.revision !== current_revision) throw new Error("This Overview changed; reload it before saving")
    if (input.action === "members") {
        if (input.actor || input.resource) throw new Error("Only the administrator may change author access")
        if (input.visibility !== undefined && !["public", "private"].includes(input.visibility)) throw new Error("Invalid visibility")
        const incoming = input.members || members
        if (!members[0]?.admin || !Array.isArray(incoming) || !incoming.length || incoming.length > 100 || author_address(incoming[0].email) !== members[0].email || !incoming[0].write) throw new Error("The administrator cannot be removed or demoted")
        const seen = new Set<string>(), grants: Record<string, string> = {}, names: string[] = []
        for (const member of incoming) {
            if (!member || typeof member.email !== "string" || typeof member.write !== "boolean") throw new Error("Invalid author")
            const email = author_address(member.email)
            if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email) || seen.has(email)) throw new Error("Authors must have distinct email addresses")
            seen.add(email); grants[email] = member.write ? "rw" : "r"
            const known = input.people?.find(person => author_address(person.email) === email)?.name || members.find(person => person.email === email)?.name
            names.push(known && known !== email ? `${known.replace(/[<>,\r\n]/g, " ")} <${email}>` : email)
        }
        // Membership and visibility are resource-wide, including translations in other files.
        const files = new Map<string, { source: string, roots: xml_node[] }>()
        for (const match of matches) if (!files.has(match.file)) files.set(match.file, { source: match.source, roots: match.roots })
        const extensions = (await editor.model(input)).extensions
        const updates = new Map<string, string>()
        for (const [file, value] of files) {
            for (const entry of content_objects(value.roots)) if (entry.node.tag === kind && entry.id === id) {
                entry.node.attrs.admin = members[0].email; entry.node.attrs.members = JSON.stringify(grants)
                entry.node.attrs.authors = names.join(",")
                entry.node.attrs.collaborators = incoming.filter(member => member.write).map(member => author_address(member.email)).join(",")
                if (input.visibility === "private") entry.node.attrs.private = "true"
                else if (input.visibility === "public") { delete entry.node.attrs.private; delete entry.node.attrs.confidential }
            }
            const diag = new_diagnostics(); validate_roots(value.roots, diag, extensions); fail_on_errors(diag)
            updates.set(file, value.roots.map(node => serialize_content(portable(node))).join("\n\n") + "\n")
        }
        for (const [file, source] of updates) editor.save(input, file, source, kind === "note" ? `note:${id}` : id, true)
        return { draft: true }
    }
    if (input.action !== "edit" || !Array.isArray(input.blocks) || input.blocks.length > 512) throw new Error("Invalid Overview command")
    const top = kind === "note" ? ["header", "p", "blockquote", "equ", "fig", "table", "code", "ol", "ul", "window", "ref", "note"] : ["header", "abstract", "keywords", "point", "window", "ref", "note"]
    for (const block of input.blocks) { check_block(block); if (!top.includes(block.tag)) throw new Error("Block is not allowed at this Overview root") }
    const parsed = parse_xml(`<research${kind === "note" ? ' kind="note"' : ""}>${input.blocks.map(serialize_content).join("\n")}</research>`, target.file)[0]
    parsed.parent = target.node
    if (authored) target.node.children.splice(target.node.children.indexOf(authored), 1, parsed); else target.node.children.push(parsed)
    const diag = new_diagnostics(); validate_roots(target.roots, diag, (await editor.model(input)).extensions); fail_on_errors(diag)
    const updated = target.roots.map(node => serialize_content(portable(node))).join("\n\n") + "\n"
    return updated === target.source ? { unchanged: true } : editor.save(input, target.file, updated, kind === "note" ? `note:${id}` : id)
}
