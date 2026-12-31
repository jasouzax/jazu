/** A research figure owns an in-memory instance of the normal map workspace. */
import type { Content_Block } from "../../shared/content/editor.ts"
import { figure_drawing } from "../../shared/research/drawing.ts"
import { map_workspace } from "./map/workspace.ts"
import type { Map_Graph } from "./map/model.ts"

export function figure_field(original: Content_Block, changed: () => void) {
    const draft = structuredClone(original), element = document.createElement("div")
    element.className = "desk_overview_figure"
    let map = draft.children.find(node => node.tag === "map")
    if (!map) { map = { tag: "map", attrs: {}, text: "", children: [] }; draft.children = [map]; draft.parts = undefined; draft.text = "" }
    const drawing = figure_drawing(map.attrs.drawing)
    if (draft.attrs.src) {
        drawing.decorations.unshift({ id: "figure-image", kind: "image", x: 0, y: 0, width: 400, height: 280, text: "", color: "primary", image: draft.attrs.src })
        delete draft.attrs.src
    }
    const model = map
    const flatten = (root: Content_Block): Content_Block[] => root.children.filter(node => node.tag === "node").flatMap(node => [node, ...flatten(node)])
    const graph = (): Map_Graph => ({ nodes: flatten(model).map((node, index) => ({ id: node.attrs.id, name: node.attrs.name || node.attrs.id, x: node.attrs.x === undefined ? index % 3 * 200 : Number(node.attrs.x) || 0, y: node.attrs.y === undefined ? Math.floor(index / 3) * 120 : Number(node.attrs.y) || 0 })), edges: model.children.filter(node => node.tag === "edge").map(node => ({ from: node.attrs.from, to: node.attrs.to, text: node.attrs.text })) })
    const mini = document.createElement("div"), side = document.createElement("div"), toggle = document.createElement("button"), active = document.createElement("details"), page = document.createElement("div"), metadata = document.createElement("div")
    mini.className = "desk_figure_canvas"; mini.dataset.displayMode = "map"; mini.dataset.mapInitial = ""
    side.className = "desk_side"; side.style.display = "none"; toggle.type = "button"; toggle.className = "desk_side_mode"; active.className = "desk_side_tabs_drop"; active.open = true; active.dataset.path = "figure:local"
    page.className = "desk_side_page"; page.dataset.path = "figure:local"; metadata.className = "desk_map"; metadata.dataset.mapKind = "figure"; page.append(metadata); side.append(toggle, active, page); mini.append(side)
    element.append(mini)
    const workspace = map_workspace(mini, { graph }, { document: drawing, change: () => changed() })
    mini.addEventListener("keydown", event => { if (event.key === "Escape" && event.defaultPrevented) event.stopPropagation() })
    return { element, history: { undo: () => workspace.history(true), redo: () => workspace.history(false), can_undo: workspace.can_undo, can_redo: workspace.can_redo }, read(): Content_Block { model.attrs.drawing = JSON.stringify(figure_drawing(JSON.stringify(workspace.snapshot()))); return draft }, dispose: () => workspace.dispose() }
}
