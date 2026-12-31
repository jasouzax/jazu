/** The content manager's view of content/: every editable XML entry and resource file. Packages are managed separately. */
import { readFileSync, existsSync, statSync } from "node:fs"
import { join, relative, extname } from "node:path"
import { createHash } from "node:crypto"
import { parse_xml, root_spans, type xml_node } from "../../../shared/content/xml.ts"
import { rules } from "../../../shared/content/schema.ts"
import type { Extensions } from "../../../shared/content/extensions.ts"
import type { Cms_Entry, Content_Block } from "../../../shared/content/editor.ts"
import { serialize_content, portable, check_block } from "./blocks.ts"
import { content_tree, package_units, package_tags, content_path } from "./sources.ts"

export const entry_tags = ["page", "project", "event", "note"]
const text_types = new Set([".md", ".markdown", ".txt", ".html", ".htm", ".css", ".scss", ".svg", ".json", ".js", ".ts", ".csv", ".yaml", ".yml"])
export const revision_of = (source: string) => createHash("sha256").update(source).digest("hex")

export function cms_schema(extensions: Extensions | undefined, languages: string[]) {
    const all: Record<string, { attrs: string[], required: string[], children: string[], bools: string[] }> = {}
    for (const [tag, rule] of Object.entries({ ...rules, ...extensions?.rules })) {
        if (package_tags.includes(tag) || tag === "component") continue
        all[tag] = { attrs: rule.attrs, required: rule.required, children: tag === "page" ? [...rule.children, ...(extensions?.top ?? [])] : rule.children, bools: rule.bools ?? [] }
    }
    return { rules: all, roots: entry_tags, languages, components: Object.fromEntries(extensions?.components ?? []) }
}

export function cms_entries(root: string, read: (name: string) => string | null, names: string[]): Cms_Entry[] {
    const entries: Cms_Entry[] = []
    for (const name of names) {
        const source = read(name)
        if (source === null) continue
        let roots: xml_node[]
        try { roots = parse_xml(source, join(root, name)) } catch { continue }
        roots.forEach((node, index) => {
            if (!package_tags.includes(node.tag)) entries.push({ file: name, index, tag: node.tag, key: node.attrs.path || node.attrs.id || "", name: node.attrs.name || "", lang: node.attrs.lang || "" })
        })
    }
    return entries
}

export function cms_read(source: string, file: string, index: number): { revision: string, block: Content_Block, xml: string } {
    const node = parse_xml(source, file)[index], span = root_spans(source)[index]
    if (!node || !span || package_tags.includes(node.tag)) throw new Error("This entry no longer exists; reload the list")
    return { revision: revision_of(source), block: portable(node), xml: source.slice(span.start, span.end) }
}

/** The new file text after replacing, appending or removing one entry; null when nothing is left. */
export function splice_entry(source: string | null, file: string, index: number | undefined, value: { block?: Content_Block, xml?: string, remove?: boolean }): string | null {
    let entry = ""
    if (!value.remove) {
        if (typeof value.xml === "string") entry = value.xml.trim()
        else if (value.block) { check_block(value.block); entry = serialize_content(value.block) }
        const roots = parse_xml(entry, file)
        if (roots.length !== 1 || !entry_tags.includes(roots[0].tag) || root_spans(entry).length !== 1) throw new Error(`Save exactly one ${entry_tags.join(", ")} entry`)
    }
    if (source === null) return entry + "\n"
    const spans = root_spans(source)
    if (index === undefined) return `${source.trimEnd()}\n\n${entry}\n`
    const span = spans[index]
    if (!span || spans.length !== parse_xml(source, file).length) throw new Error("This entry no longer exists; reload the list")
    if (value.remove && spans.length === 1) return null
    return source.slice(0, span.start) + entry + source.slice(span.end)
}

export function cms_files(root: string): { path: string, size: number }[] {
    return content_tree(root)
        .filter(name => !name.endsWith(".xml"))
        .slice(0, 5000).map(path => ({ path, size: statSync(join(root, path)).size }))
}

export function editable_file(root: string, name: unknown): string {
    const file = content_path(root, name)
    if (extname(file).toLowerCase() === ".xml") throw new Error("Edit XML through its content entry")
    return file
}

export function read_file(file: string): { revision: string, text?: string, size: number } {
    if (!existsSync(file) || !statSync(file).isFile()) throw new Error("File not found")
    const size = statSync(file).size, bytes = readFileSync(file)
    return { revision: createHash("sha256").update(bytes).digest("hex"), size, ...(text_types.has(extname(file).toLowerCase()) && size <= 400_000 ? { text: bytes.toString("utf8") } : {}) }
}


/** Root authored objects and nested note collections, excluding inline research annotations. */
export function content_objects(roots: xml_node[]): { node: xml_node, id: string, lang?: string }[] {
    const out: { node: xml_node, id: string, lang?: string }[] = []
    const visit = (node: xml_node, prefix = "", inherited_lang?: string) => {
        if (!["project", "note"].includes(node.tag)) return
        const id = prefix + node.attrs.id, lang = node.attrs.lang || inherited_lang; out.push({ node, id, lang })
        if (node.tag === "note") for (const child of node.children) if (child.tag === "note") visit(child, id + "/", lang)
    }
    roots.forEach(node => visit(node)); return out
}
