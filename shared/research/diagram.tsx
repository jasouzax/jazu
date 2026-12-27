/* An embedded <map> becomes a static SVG: boxes at their authored x/y, nested nodes inside their parent, arrows for edges. */
import { jsx, type vnode } from "../vnode/vnode.tsx"
import type { xml_node } from "../content/xml.ts"
import { figure_diagram } from "./figure.tsx"

type box = { id: string, name: string, x: number, y: number, w: number, h: number, children: box[], depth: number }
const font = 11, pad = 12, head = 20
export function map_diagram(map: xml_node, alt: string, uid: string): vnode {
    if (map.attrs.drawing) return figure_diagram(map, alt, uid)
    const nodes = (parent: xml_node) => parent.children.filter(child => child.tag === "node")
    let auto = 0
    const build = (node: xml_node, depth: number): box => {
        const children = nodes(node).map(child => build(child, depth + 1))
        const name = node.attrs.name || node.attrs.id, label = name.length * font * 0.58 + 2 * pad
        const index = auto++, x = Number(node.attrs.x), y = Number(node.attrs.y)
        const own: box = { id: node.attrs.id, name, x: Number.isFinite(x) ? x : (index % 3) * 190, y: Number.isFinite(y) ? y : Math.floor(index / 3) * 80, w: label, h: 28, children, depth }
        if (children.length) {
            const left = Math.min(...children.map(c => c.x)) - pad, top = Math.min(...children.map(c => c.y)) - pad - head
            const right = Math.max(...children.map(c => c.x + c.w)) + pad, bottom = Math.max(...children.map(c => c.y + c.h)) + pad
            own.x = left; own.y = top; own.w = Math.max(label, right - left); own.h = bottom - top
        }
        return own
    }
    const roots = nodes(map).map(node => build(node, 0)), all: box[] = []
    const flat = (item: box) => { all.push(item); item.children.forEach(flat) }
    roots.forEach(flat)
    if (!all.length) return <svg class="research_paper_diagram" role="img" aria-label={alt} width="10" height="10" viewBox="0 0 10 10" />
    const left = 0, top = 0
    const width = Math.max(10, ...all.map(b => b.x + b.w + 8)), height = Math.max(10, ...all.map(b => b.y + b.h + 8))
    const by_id = new Map(all.map(item => [item.id, item]))
    const centre = (item: box) => [item.x + item.w / 2, item.y + item.h / 2]
    const edge_point = (item: box, towards: number[]) => {
        const [cx, cy] = centre(item), dx = towards[0] - cx, dy = towards[1] - cy
        if (!dx && !dy) return [cx, cy]
        const scale = 1 / Math.max(Math.abs(dx) / (item.w / 2), Math.abs(dy) / (item.h / 2))
        return [cx + dx * scale, cy + dy * scale]
    }
    const edges = map.children.filter(child => child.tag === "edge").flatMap(edge => {
        const from = by_id.get(edge.attrs.from), to = by_id.get(edge.attrs.to)
        if (!from || !to) return []
        const start = edge_point(from, centre(to)), end = edge_point(to, centre(from))
        return [<g><line x1={start[0].toFixed(1)} y1={start[1].toFixed(1)} x2={end[0].toFixed(1)} y2={end[1].toFixed(1)} marker-end={`url(#${uid})`} />{edge.attrs.text ? <text class="research_paper_diagram_edge" fill="currentColor" stroke="none" font-size="9" x={((start[0] + end[0]) / 2).toFixed(1)} y={((start[1] + end[1]) / 2 - 3).toFixed(1)} text-anchor="middle">{edge.attrs.text}</text> : null}</g>]
    })
    return (
        <svg class="research_paper_diagram" role="img" aria-label={alt} viewBox={`${left} ${top} ${width} ${height}`} width={width} height={height} overflow="hidden" preserveAspectRatio="xMidYMid meet">
            <defs><marker id={uid} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="currentColor" /></marker></defs>
            {all.slice().sort((a, b) => a.depth - b.depth).map(item => (
                <g>
                    <rect x={item.x.toFixed(1)} y={item.y.toFixed(1)} width={item.w.toFixed(1)} height={item.h.toFixed(1)} rx={item.children.length ? 2 : 8} fill={item.children.length ? "none" : "#f2f2f2"} stroke="currentColor" class={item.children.length ? "research_paper_diagram_group" : "research_paper_diagram_box"} />
                    <text x={(item.x + item.w / 2).toFixed(1)} y={(item.y + (item.children.length ? 14 : item.h / 2 + 4)).toFixed(1)} fill="currentColor" stroke="none" text-anchor="middle" font-size={font}>{item.name}</text>
                </g>
            ))}
            <g class="research_paper_diagram_edges" fill="none" stroke="currentColor" stroke-width="1">{edges}</g>
        </svg>
    )
}
