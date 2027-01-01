/* Structural checks for one <research>: ids, placement, safe links and display-only content. */
import type { xml_node } from "./xml.ts"
import { walk_nodes, where_of } from "./xml.ts"
import type { diagnostics } from "../diag.ts"
import { report_error } from "../diag.ts"
import { block_equation, research_cite, research_id, research_link } from "./research_body.ts"
import { figure_drawing } from "../research/drawing.ts"

const structural = new Set(["research", "abstract", "point", "ol", "ul", "table", "tr", "code"])
const catalogued = new Set(["ref", "note", "equ", "fig", "table", "code", "ol"])
export function check_research(root: xml_node, diag: diagnostics): void {
    for (const tag of ["header", "abstract", "keywords"]) if (root.children.filter(child => child.tag === tag).length > 1) report_error(diag, where_of(root), `research may contain only one <${tag}>`)
    const windows: xml_node[] = []
    walk_nodes(root, node => { if (node.tag === "window") windows.push(node) })
    const ids = new Set(windows.map(node => node.attrs.id).filter(Boolean))
    if (ids.size !== windows.filter(node => node.attrs.id).length) report_error(diag, where_of(root), "Duplicate Overview window id")
    const seen = new Map<string, xml_node>()
    const depth = (node: xml_node) => { let count = 0; for (let up = node.parent; up && up !== root; up = up.parent) if (up.tag === "point") count++; return count }
    walk_nodes(root, node => {
        const here = where_of(node)
        if (node.tag === "map" && node.attrs.drawing) {
            try { figure_drawing(node.attrs.drawing) } catch (error) { report_error(diag, here, error instanceof Error ? error.message : "Invalid figure drawing") }
        }
        if (structural.has(node.tag) && node.text.trim()) report_error(diag, here, `<${node.tag}> holds blocks; put text inside <p>`)
        if (node.attrs.id !== undefined) {
            if (!research_id.test(node.attrs.id)) report_error(diag, here, `id "${node.attrs.id}" must start with a letter and use letters, digits, _ or -`)
            else if (node.tag === "li" || node.tag === "line") {
                const scope = node.parent!
                if (scope.children.some(other => other !== node && other.tag === node.tag && other.attrs.id === node.attrs.id)) report_error(diag, here, `duplicate id "${node.attrs.id}"`)
            } else if (catalogued.has(node.tag) || node.tag === "point") {
                if (seen.has(node.attrs.id)) report_error(diag, here, `duplicate research id "${node.attrs.id}"`)
                seen.set(node.attrs.id, node)
            }
        }
        if (node.tag === "point" && depth(node) > 4) report_error(diag, here, "points nest at most five levels deep (h2 to h6)")
        if (node.tag === "a" && !research_link(node.attrs.href ?? "")) report_error(diag, here, "unsafe research link")
        if (node.tag === "cite" && !research_cite.test(node.attrs.ref ?? "")) report_error(diag, here, `cite ref "${node.attrs.ref}" must be id, id:item or project#id`)
        if (node.tag === "equ" && !node.text.trim()) report_error(diag, here, "<equ> needs a formula")
        if (node.tag === "equ" && !block_equation(node) && (node.attrs.id !== undefined || node.attrs.name !== undefined)) report_error(diag, here, "an inline <equ> inside text cannot be labeled; put it directly in a point")
        if (["code", "table", "fig"].includes(node.tag) && node.attrs.window && !ids.has(node.attrs.window)) report_error(diag, here, "Embedded window must name an Overview window id")
        if (node.tag === "window" && node.attrs.split && Number(node.attrs.split) > windows.indexOf(node)) report_error(diag, here, "Overview split must refer to an earlier window")
        if (node.tag === "window" && node.attrs.autorun !== undefined && !["save", "manual"].includes(node.attrs.autorun)) report_error(diag, here, "Window autorun must be save or manual")
        if (node.tag === "window" && node.attrs.output !== undefined && node.attrs.output.length > 200_000) report_error(diag, here, "Precomputed output exceeds 200000 characters")
        if (node.tag === "fig") {
            const maps = node.children.filter(child => child.tag === "map").length
            if (!node.attrs.window && !!node.attrs.src === !!maps) report_error(diag, here, "<fig> needs exactly one of src or an embedded <map>")
            if (node.attrs.src && !research_link(node.attrs.src) && !/^\/[^/\\]/.test(node.attrs.src)) report_error(diag, here, "unsafe figure source")
        }
        if (node.tag === "line" && node.attrs.indent !== undefined && !/^[0-8]$/.test(node.attrs.indent)) report_error(diag, here, "line indent must be 0 to 8")
        if ((node.tag === "th" || node.tag === "td") && node.attrs.colspan !== undefined && !/^[1-9]\d?$/.test(node.attrs.colspan)) report_error(diag, here, "colspan must be a positive number")
        if ((node.tag === "th" || node.tag === "td") && node.attrs.align !== undefined && !["left", "center", "right"].includes(node.attrs.align)) report_error(diag, here, "align must be left, center or right")
    })
}
