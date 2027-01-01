/* The research paper model: numbering, the catalog and citation resolution. Pure data, no rendering,
 * so the static print and the live desk see exactly the same numbers. */
import type { xml_node } from "../content/xml.ts"
import { block_equation, research_prefixes, type research_kind } from "../content/research_body.ts"

export type paper_source = { id: string, name: string, private: boolean, node: xml_node, authors?: string[], url?: string }
export type paper_entry = { id: string, kind: research_kind, number: string, prefix: string, labeled: boolean, name: string, node: xml_node, items: Map<string, string> }
export type paper = { source: paper_source, entries: paper_entry[], by_id: Map<string, paper_entry>, notes: paper_entry[], warnings: string[] }
export type paper_lookup = (project_id: string) => paper_source | undefined

export const roman = (value: number): string => {
    const steps: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]
    let rest = value, out = ""
    for (const [size, mark] of steps) while (rest >= size) { out += mark; rest -= size }
    return out
}
export const letters = (value: number, base = 65): string => { let out = "", rest = value; while (rest > 0) { rest--; out = String.fromCharCode(base + rest % 26) + out; rest = Math.floor(rest / 26) } return out }
export const plain_text = (node: xml_node): string => (node.parts ?? [node.text, ...node.children.map((_, index) => index)]).map(part => typeof part === "string" ? part : plain_text(node.children[part])).join("").replace(/\s+/g, " ").trim()
export const labeled_list = (node: xml_node): boolean => node.tag === "ol" && (node.attrs.id !== undefined || node.attrs.name !== undefined)

/** Number every `li` of a list as 1, 1.1, 1.2.1 and remember ids and paths for citations. */
function number_items(list: xml_node, items: Map<string, string>, base = ""): void {
    let count = 0
    for (const item of list.children.filter(child => child.tag === "li")) {
        const path = `${base}${++count}`
        items.set(path, path)
        if (item.attrs.id) items.set(item.attrs.id, path)
        for (const inner of item.children.filter(child => child.tag === "ol" || child.tag === "ul")) number_items(inner, items, `${path}.`)
    }
}
export function build_paper(source: paper_source): paper {
    const entries: paper_entry[] = [], by_id = new Map<string, paper_entry>(), warnings: string[] = []
    const counts: Record<string, number> = {}
    const add = (node: xml_node, kind: research_kind, number: string, name: string) => {
        const id = node.attrs.id ?? `${kind}-${number}`.replace(/[^A-Za-z0-9_-]/g, "")
        const entry: paper_entry = { id, kind, number, prefix: node.attrs.prefix ?? research_prefixes[kind], labeled: node.attrs.prefix !== undefined, name, node, items: new Map() }
        entries.push(entry); if (!by_id.has(id)) by_id.set(id, entry)
        return entry
    }
    const next = (kind: string) => counts[kind] = (counts[kind] ?? 0) + 1
    const visit = (node: xml_node) => {
        if (node.tag === "ref") add(node, "ref", String(next("ref")), plain_text(node))
        else if (node.tag === "note") add(node, "note", letters(next("note"), 97), plain_text(node))
        else if (node.tag === "equ" && block_equation(node)) add(node, "equ", String(next("equ")), node.attrs.name ?? "")
        else if (node.tag === "fig") add(node, "fig", String(next("fig")), node.attrs.name ?? "")
        else if (node.tag === "table") add(node, "table", roman(next("table")), node.attrs.name ?? "")
        else if (node.tag === "code") {
            const entry = add(node, "code", String(next("code")), node.attrs.name ?? "")
            node.children.filter(child => child.tag === "line").forEach((line, index) => { entry.items.set(String(index + 1), String(index + 1)); if (line.attrs.id) entry.items.set(line.attrs.id, String(index + 1)) })
        } else if (labeled_list(node)) number_items(node, add(node, "ol", String(next("ol")), node.attrs.name ?? "").items)
        for (const child of node.children) visit(child)
    }
    visit(source.node)
    return { source, entries, by_id, notes: entries.filter(entry => entry.kind === "note"), warnings }
}

export type cite_target = { paper: paper, entry?: paper_entry, item?: string, foreign: boolean }
export type cite_result = { ok: true, target: cite_target } | { ok: false, label: string }
const cache = new WeakMap<xml_node, paper>()
export const paper_of = (source: paper_source): paper => { let found = cache.get(source.node); if (!found) cache.set(source.node, found = build_paper(source)); return found }

/** Resolve `id`, `id:item`, `project#id` or `project#` for a paper. A private paper is only visible
 * to a private paper; anything hidden or missing across projects gives no hint that it exists. */
export function resolve_cite(current: paper, ref: string, lookup: paper_lookup): cite_result {
    const hash = ref.indexOf("#"), project = hash < 0 ? "" : ref.slice(0, hash), rest = hash < 0 ? ref : ref.slice(hash + 1)
    const [id, item] = [rest.split(":")[0], rest.includes(":") ? rest.slice(rest.indexOf(":") + 1) : undefined]
    let paper = current, foreign = false
    if (project && project !== current.source.id) {
        const other = lookup(project)
        if (!other || other.private && !current.source.private) return { ok: false, label: "[?]" }
        paper = paper_of(other); foreign = true
    }
    if (!id) return foreign ? { ok: true, target: { paper, foreign } } : { ok: false, label: `[?:${ref}]` }
    const entry = paper.by_id.get(id)
    if (!entry) return { ok: false, label: `[?:${foreign ? ref : id}]` }
    if (item !== undefined && !entry.items.has(item)) return { ok: false, label: `[?:${ref}]` }
    return { ok: true, target: { paper, entry, item: item === undefined ? undefined : entry.items.get(item), foreign } }
}
const wrap: Record<string, [string, string]> = { ref: ["[", "]"], equ: ["(", ")"], code: ["{", "}"] }
/** The visible text of a citation: [prefix ]wrapped number[, at][ #project]. */
export function cite_text(target: cite_target, attrs: { prefix?: string, at?: string, title?: string, caption?: string }): string {
    const { entry, paper, foreign } = target
    if (!entry) return `${attrs.prefix !== undefined ? "Paper " : ""}#${paper.source.id}${attrs.title === "true" ? ` ${paper.source.name}` : ""}`
    const code_line = entry.kind === "code" && target.item !== undefined
    const number = code_line ? entry.number : target.item ?? entry.number, at = attrs.at ?? (code_line ? `line ${target.item}` : undefined), inner = at ? `${number}, ${at}` : number
    const [open, close] = target.item !== undefined && entry.kind !== "code" ? ["", ""] : wrap[entry.kind] ?? ["", ""]
    const caption = attrs.caption === "true" && !target.item && entry.kind !== "ref" && entry.kind !== "note" ? entry.name : ""
    const default_prefix = attrs.caption === "true" ? ({ fig: "Figure", table: "Table" } as Record<string, string>)[entry.kind] || entry.prefix : entry.prefix
    const prefix = attrs.prefix === undefined ? "" : (attrs.prefix === "true" || attrs.prefix === "" ? caption && !entry.labeled ? entry.kind === "fig" ? "Fig" : "" : default_prefix : attrs.prefix)
    return `${prefix ? prefix + " " : ""}${open}${inner}${close}${caption ? `${entry.kind === "equ" ? " " : ": "}${caption}` : ""}${foreign ? ` #${paper.source.id}` : ""}${foreign && attrs.title === "true" ? ` ${paper.source.name}` : ""}`
}

const block_names: Record<string, string> = { equ: "Equation", fig: "Figure", table: "Table", code: "Algorithm", ol: "List", ul: "List" }
/** One short line saying what a point starts with: its first paragraph, else its first block. */
export function point_summary(point: xml_node, limit = 90): string {
    const first = point.children.find(child => child.tag !== "point")
    if (!first) return ""
    const text = first.tag === "p" ? plain_text(first) : [block_names[first.tag] ?? first.tag, first.attrs.name || plain_text(first)].filter(Boolean).join(": ")
    return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}\u2026` : text
}
/** Sync path of a point: its index in <research>, then each nested index inside its parent point. */
export function point_paths(research: xml_node): Map<xml_node, string> {
    const out = new Map<xml_node, string>()
    const walk = (parent: xml_node, base: string) => parent.children.forEach((child, index) => { if (child.tag !== "point") return; const path = base ? `${base}.${index}` : String(index); out.set(child, path); walk(child, path) })
    walk(research, "")
    return out
}
