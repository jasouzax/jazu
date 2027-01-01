/* The research paper body: scoped, inert reading markup plus cataloged entities. Mixed text order is
 * kept by xml_node.parts, so the same tree is authored in XML and edited block by block in the desk. */
import type { Tag_Rule } from "./rule.ts"
import type { xml_node } from "./xml.ts"
import { window_rule } from "./tags/window.ts"
import { map_rule } from "./tags/map.ts"

export const research_inline = ["b", "i", "u", "sc", "tt", "sub", "sup", "br", "a", "cite", "equ", "note", "ref"]
const inline_rule = (attrs: string[] = [], required: string[] = []): Tag_Rule => ({ attrs, required, children: research_inline })
const catalog = ["id", "name", "prefix"]
export const research_vocabulary: Record<string, Tag_Rule> = {
    window: window_rule,
    map: { ...map_rule, attrs: [...map_rule.attrs, "drawing"] },
    header: inline_rule(),
    abstract: { attrs: [], required: [], children: ["p"] },
    keywords: { attrs: [], required: [], children: [] },
    point: { attrs: ["name", "id"], required: ["name"], children: ["point", "p", "blockquote", "equ", "fig", "table", "code", "ol", "ul", "window"] },
    p: inline_rule(),
    blockquote: inline_rule(),
    b: inline_rule(), i: inline_rule(), u: inline_rule(), sc: inline_rule(), tt: inline_rule(), sub: inline_rule(), sup: inline_rule(),
    br: { attrs: [], required: [], children: [] },
    a: inline_rule(["href"], ["href"]),
    cite: { attrs: ["ref", "prefix", "at", "title", "caption"], required: ["ref"], children: [], bools: ["title", "caption"] },
    ref: inline_rule(["id", "prefix"]),
    note: inline_rule(["id", "prefix"]),
    equ: { attrs: catalog, required: [], children: [] },
    fig: { attrs: [...catalog, "window", "src", "alt", "wide"], required: [], children: ["map"], bools: ["wide"] },
    table: { attrs: [...catalog, "window", "wide"], required: [], children: ["tr"], bools: ["wide"] },
    tr: { attrs: [], required: [], children: ["th", "td"] },
    th: inline_rule(["colspan", "align"]),
    td: inline_rule(["colspan", "align"]),
    code: { attrs: [...catalog, "window"], required: [], children: ["line"] },
    line: inline_rule(["id", "indent"]),
    ol: { attrs: catalog, required: [], children: ["li"] },
    ul: { attrs: [], required: [], children: ["li"] },
    li: { attrs: ["id"], required: [], children: [...research_inline, "p", "ol", "ul"] },
}
/** Entities that carry a number and appear in the List of Contents, in document order. */
export const research_kinds = ["ref", "equ", "code", "fig", "table", "ol", "note"] as const
export type research_kind = typeof research_kinds[number]
/** Default label prefixes, replaceable per entity with prefix="...". */
export const research_prefixes: Record<research_kind, string> = { ref: "Reference", equ: "Equation", code: "Algorithm", fig: "Fig.", table: "TABLE", ol: "List", note: "Note" }
export const research_id = /^[A-Za-z][A-Za-z0-9_-]*$/
export const research_cite = /^(?:(?:[a-z0-9-]+|notes\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*)#)?(?:[A-Za-z][A-Za-z0-9_-]*)?(?::[A-Za-z0-9._-]+)?$/
export const research_inline_parents = new Set(["header", "p", "blockquote", "b", "i", "u", "sc", "tt", "sub", "sup", "a", "ref", "note", "th", "td", "line", "li"])
export const in_research = (node: xml_node): boolean => { for (let up = node.parent; up; up = up.parent) if (up.tag === "research") return true; return false }
/** An <equ> inside running text is an inline formula; directly under a point it is a numbered block. */
export const block_equation = (node: xml_node): boolean => node.tag === "equ" && !!node.parent && !research_inline_parents.has(node.parent.tag)
export const research_link = (value: string): boolean => !/[\u0000-\u0020\u007f\\]/.test(value) && !value.startsWith("//") && (!/^[a-z][a-z\d+.-]*:/i.test(value) || /^(https?:|mailto:|tel:)/i.test(value))
