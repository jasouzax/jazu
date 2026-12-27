/** Static, printable counterpart of the figure canvas. The origin is always the crop boundary. */
import { jsx, type vnode } from "../vnode/vnode.tsx"
import type { xml_node } from "../content/xml.ts"
import { figure_drawing, type Figure_Shape, type Point } from "./drawing.ts"

const paint = (value: string | undefined, fallback = "currentColor") => value === "primary" ? "currentColor" : value === "none" ? "none" : value || fallback
const path = (points: Point[]) => points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ")
const snap = (value: number) => Math.round(value / 20) * 20
function orthogonal(points: Point[]): Point[] {
    const result: Point[] = []
    for (const point of points) {
        const previous = result.at(-1)
        if (previous && previous.x !== point.x && previous.y !== point.y) result.push({ x: point.x, y: previous.y })
        if (!previous || previous.x !== point.x || previous.y !== point.y) result.push(point)
    }
    return result
}
export function figure_diagram(map: xml_node, alt: string, uid: string): vnode {
    const drawing = figure_drawing(map.attrs.drawing), nodes: xml_node[] = []
    const visit = (node: xml_node) => { for (const child of node.children) if (child.tag === "node") { nodes.push(child); visit(child) } }; visit(map)
    const boxes = nodes.map((node, index) => {
        const at = drawing.positions[node.attrs.id]
        const coordinate = (value: string | undefined, fallback: number) => value !== undefined && Number.isFinite(Number(value)) ? Number(value) : fallback
        return { node, x: at?.x ?? coordinate(node.attrs.x, (index % 3) * 200), y: at?.y ?? coordinate(node.attrs.y, Math.floor(index / 3) * 120), width: at?.width ?? 160, height: at?.height ?? 40, border: at?.border, background: at?.background }
    })
    const by_id = new Map(boxes.map(box => [box.node.attrs.id, box]))
    const edges = map.children.filter(child => child.tag === "edge").map(node => ({ from: node.attrs.from, to: node.attrs.to, text: node.attrs.text }))
    for (const key of Object.keys(drawing.routes)) if (key.startsWith("link:")) { const [from, to] = key.slice(5).split("→"); if (!edges.some(edge => edge.from === from && edge.to === to)) edges.push({ from, to, text: "" }) }
    const lines = edges.flatMap(edge => {
        const from = by_id.get(edge.from), to = by_id.get(edge.to); if (!from || !to) return []
        const a = { x: from.x + from.width, y: from.y + snap(from.height / 2) }, b = { x: to.x, y: to.y + snap(to.height / 2) }, mid = snap((a.x + b.x) / 2)
        const saved = drawing.routes[`${edge.from}→${edge.to}`]
        const bends = a.x + 80 <= b.x ? [{ x: mid, y: a.y }, { x: mid, y: b.y }] : [{ x: a.x + 40, y: a.y }, { x: a.x + 40, y: Math.min(a.y, b.y) - 120 }, { x: b.x - 40, y: Math.min(a.y, b.y) - 120 }, { x: b.x - 40, y: b.y }]
        return [{ ...edge, points: orthogonal([a, ...(saved?.length ? saved : bends), b]) }]
    })
    const visible = [...boxes, ...drawing.decorations].filter(box => box.x + box.width > 0 && box.y + box.height > 0)
    const width = Math.max(10, ...visible.map(box => box.x + box.width + 8), ...lines.flatMap(line => line.points.map(p => p.x + 8)))
    const height = Math.max(10, ...visible.map(box => box.y + box.height + 8), ...lines.flatMap(line => line.points.map(p => p.y + 8)))
    const marker = (style: string | undefined) => style && style !== "none" ? `url(#${uid}-${style})` : undefined
    function text_shape(shape: Figure_Shape): vnode {
        const align = shape.align ?? "nw", horizontal = align.includes("e") ? "end" : align === "n" || align === "c" || align === "s" ? "middle" : "start"
        const x = shape.x + (horizontal === "end" ? shape.width - 8 : horizontal === "middle" ? shape.width / 2 : 8)
        const rows: { text: string, bold?: boolean, italic?: boolean, underline?: boolean }[][] = [[]]
        for (const run of shape.runs ?? [{ text: shape.text }]) run.text.split("\n").forEach((text, i) => { if (i) rows.push([]); rows.at(-1)!.push({ ...run, text }) })
        const y = shape.y + (align.startsWith("s") ? shape.height - rows.length * 20 : align === "w" || align === "c" || align === "e" ? (shape.height - rows.length * 20) / 2 : 0) + 16
        return <text fill={paint(shape.color)} font-size="14" font-family="sans-serif" text-anchor={horizontal}>{rows.map((row, index) => <tspan x={x} y={y + index * 20}>{row.map(run => <tspan font-weight={run.bold ? "bold" : "normal"} font-style={run.italic ? "italic" : "normal"} text-decoration={run.underline ? "underline" : "none"}>{run.text}</tspan>)}</tspan>)}</text>
    }
    function elbow(shape: Figure_Shape): Point[] {
        const a = { x: shape.reverse_x ? shape.width : 0, y: shape.reverse_y ? shape.height : 0 }, b = { x: shape.reverse_x ? 0 : shape.width, y: shape.reverse_y ? 0 : shape.height }
        return (shape.points ?? orthogonal([a, { x: snap(shape.width / 2), y: a.y }, { x: snap(shape.width / 2), y: b.y }, b])).map(p => ({ x: shape.x + p.x, y: shape.y + p.y }))
    }
    return <svg class="research_paper_diagram" role="img" aria-label={alt} viewBox={`0 0 ${width} ${height}`} width={width} height={height} overflow="hidden">
        <defs>
            <clipPath id={`${uid}-crop`}><rect x="0" y="0" width={width} height={height}/></clipPath>
            <marker id={`${uid}-arrow`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" fill="context-stroke"/></marker>
            <marker id={`${uid}-diamond`} viewBox="0 0 10 8" refX="9" refY="4" markerWidth="9" markerHeight="7" orient="auto-start-reverse"><path d="M0 4L5 0L10 4L5 8z" fill="context-stroke"/></marker>
        </defs>
        <g clip-path={`url(#${uid}-crop)`}>
            {drawing.decorations.map(shape => <g>{shape.kind === "rectangle" ? <rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} fill={paint(shape.background, shape.fill ? paint(shape.color) : "none")} stroke={paint(shape.border)} stroke-width="1.5"/> : shape.kind === "text" ? text_shape(shape) : shape.kind === "image" ? <image x={shape.x} y={shape.y} width={shape.width} height={shape.height} href={shape.image}/> : <path d={path(elbow(shape))} fill="none" stroke={paint(shape.color)} stroke-width="1.5" marker-start={marker(shape.start_style)} marker-end={marker(shape.end_style ?? "arrow")}/>}{["rectangle", "elbow"].includes(shape.kind) && shape.text ? text_shape(shape) : null}</g>)}
            {boxes.map(box => <g><rect x={box.x} y={box.y} width={box.width} height={box.height} rx="4" fill={paint(box.background, "none")} stroke={paint(box.border)} /><text x={box.x + box.width / 2} y={box.y + box.height / 2 + 4} text-anchor="middle" fill="currentColor" font-size="12" font-family="sans-serif">{box.node.attrs.name || box.node.attrs.id}</text></g>)}
            {lines.map(line => <g><path d={path(line.points)} fill="none" stroke="currentColor" marker-end={marker("arrow")}/>{line.text ? <text x={line.points[0].x} y={line.points[0].y - 6} font-size="11" fill="currentColor">{line.text}</text> : null}</g>)}
        </g>
    </svg>
}
