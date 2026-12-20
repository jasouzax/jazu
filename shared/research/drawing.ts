/** Portable figure drawing data. Camera state belongs to the editor, never the published figure. */
import { research_link } from "../content/research_body.ts"
export type Point = { x: number, y: number }
export type Placement = Point & { width?: number, height?: number, preview?: boolean, border?: string, background?: string }
export type Figure_Shape = Placement & { id: string, kind: "rectangle" | "text" | "elbow" | "image", width: number, height: number, text: string, color: string, border?: string, fill?: boolean, image?: string, points?: Point[], reverse_x?: boolean, reverse_y?: boolean, start_style?: "none" | "arrow" | "diamond", end_style?: "none" | "arrow" | "diamond", align?: "nw" | "n" | "ne" | "w" | "c" | "e" | "sw" | "s" | "se", runs?: { text: string, bold?: boolean, italic?: boolean, underline?: boolean }[] }
export type Figure_Drawing = { version: 1, positions: Record<string, Placement>, routes: Record<string, Point[]>, decorations: Figure_Shape[] }
const point = (value: any): value is Point => value && Number.isFinite(value.x) && Number.isFinite(value.y) && Math.abs(value.x) < 1e6 && Math.abs(value.y) < 1e6
const paint = (value: unknown) => value === undefined || value === "primary" || value === "none" || typeof value === "string" && /^#[a-f\d]{6}$/i.test(value)
export function figure_drawing(source = ""): Figure_Drawing {
    if (!source) return { version: 1, positions: {}, routes: {}, decorations: [] }
    if (new TextEncoder().encode(source).byteLength > 400000) throw new Error("Figure drawing exceeds 400 KB")
    const data = JSON.parse(source) as Figure_Drawing
    if (!data || data.version !== 1 || !data.positions || !data.routes || !Array.isArray(data.decorations) || data.decorations.length > 100) throw new Error("Invalid figure drawing")
    const positions = Object.entries(data.positions), routes = Object.entries(data.routes)
    if (positions.length > 2000 || routes.length > 2000) throw new Error("Too many figure elements")
    for (const [, at] of positions) if (!point(at) || !paint(at.border) || !paint(at.background) || at.width !== undefined && (!Number.isFinite(at.width) || at.width < 40 || at.width > 4000) || at.height !== undefined && (!Number.isFinite(at.height) || at.height < 40 || at.height > 4000)) throw new Error("Invalid figure position")
    for (const [, points] of routes) if (!Array.isArray(points) || points.length > 128 || !points.every(point)) throw new Error("Invalid figure connector")
    for (const shape of data.decorations) {
        if (!point(shape) || typeof shape.id !== "string" || !["rectangle", "text", "elbow", "image"].includes(shape.kind) || typeof shape.text !== "string" || shape.text.length > 4000 || typeof shape.color !== "string" || !paint(shape.color) || !paint(shape.border) || !paint(shape.background) || !Number.isFinite(shape.width) || !Number.isFinite(shape.height) || shape.width < 20 || shape.height < 20 || shape.width > 4000 || shape.height > 4000) throw new Error("Invalid figure shape")
        if (shape.points && (!Array.isArray(shape.points) || shape.points.length < 2 || shape.points.length > 128 || !shape.points.every(point))) throw new Error("Invalid figure elbow")
        if (shape.start_style && !["none", "arrow", "diamond"].includes(shape.start_style) || shape.end_style && !["none", "arrow", "diamond"].includes(shape.end_style)) throw new Error("Invalid figure marker")
        if (shape.align && !["nw", "n", "ne", "w", "c", "e", "sw", "s", "se"].includes(shape.align)) throw new Error("Invalid figure text alignment")
        if (shape.runs && (!Array.isArray(shape.runs) || shape.runs.length > 4000 || shape.runs.some(run => !run || typeof run.text !== "string" || [run.bold, run.italic, run.underline].some(value => value !== undefined && typeof value !== "boolean")) || shape.runs.map(run => run.text).join("") !== shape.text)) throw new Error("Invalid figure text styles")
        if (shape.image && !/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=]+$/i.test(shape.image) && !((research_link(shape.image) || /^\/[^/\\]/.test(shape.image)) && (!/^[a-z][a-z\d+.-]*:/i.test(shape.image) || /^https?:/i.test(shape.image)))) throw new Error("Invalid figure image")
    }
    // Copy only document fields: in particular, never persist a viewport supplied by the client.
    return { version: 1, positions: Object.fromEntries(positions), routes: Object.fromEntries(routes), decorations: data.decorations }
}
