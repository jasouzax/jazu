/** A research figure owns an in-memory instance of the normal map workspace. */
import type { Content_Block } from "../../shared/content/editor.ts"
import { figure_drawing } from "../../shared/research/drawing.ts"
import { map_workspace } from "./map/workspace.ts"
import type { Map_Graph } from "./map/model.ts"
import { text } from "../index.ts"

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
    const tools = document.createElement("div"), pick = document.createElement("select"), name = document.createElement("input")
    tools.className = "desk_overview_figure_nodes"; pick.ariaLabel = text("site_overview_figure_node"); name.ariaLabel = text("site_overview_figure_label")
    const mini = document.createElement("div"), side = document.createElement("div"), toggle = document.createElement("button"), active = document.createElement("details"), page = document.createElement("div"), metadata = document.createElement("div")
    mini.className = "desk_figure_canvas"; mini.dataset.displayMode = "map"; mini.dataset.mapInitial = ""
    side.className = "desk_side"; side.style.display = "none"; toggle.type = "button"; toggle.className = "desk_side_mode"; active.className = "desk_side_tabs_drop"; active.open = true; active.dataset.path = "figure:local"
    page.className = "desk_side_page"; page.dataset.path = "figure:local"; metadata.className = "desk_map"; metadata.dataset.mapKind = "figure"; page.append(metadata); side.append(toggle, active, page); mini.append(side)
    element.append(tools, mini)
    const workspace = map_workspace(mini, { graph }, { document: drawing, change: () => changed() })
    function list(wanted = pick.value): void {
        const nodes = flatten(model); pick.replaceChildren(...nodes.map(node => { const option = document.createElement("option"); option.value = node.attrs.id; option.textContent = node.attrs.name || node.attrs.id; return option }))
        pick.value = nodes.some(node => node.attrs.id === wanted) ? wanted : nodes[0]?.attrs.id || ""
        name.value = nodes.find(node => node.attrs.id === pick.value)?.attrs.name || ""; name.disabled = pick.disabled = !nodes.length
    }
    const button = (key: string, action: () => void) => { const node = document.createElement("button"); node.type = "button"; node.textContent = text(key); node.addEventListener("click", action); return node }
    tools.append(pick, name, button("site_overview_figure_node_add", () => {
        const nodes = flatten(model); if (nodes.length >= 2000) return
        let id = 1; while (nodes.some(node => node.attrs.id === `node-${id}`)) id++
        model.parts = undefined; model.text = ""; model.children.push({ tag: "node", attrs: { id: `node-${id}`, name: text("site_overview_figure_node"), x: "40", y: String(40 + nodes.length * 80) }, text: "", children: [] })
        list(`node-${id}`); workspace.refresh(); changed()
    }), button("site_overview_figure_node_remove", () => {
        if (!pick.value) return
        const remove = (parent: Content_Block): void => { parent.parts = undefined; parent.text = ""; parent.children = parent.children.filter(node => node.tag !== "node" || node.attrs.id !== pick.value); parent.children.filter(node => node.tag === "node").forEach(remove) }
        remove(model); const ids = new Set(flatten(model).map(node => node.attrs.id)); model.children = model.children.filter(node => node.tag !== "edge" || ids.has(node.attrs.from) && ids.has(node.attrs.to))
        list(); workspace.refresh(); changed()
    }))
    pick.addEventListener("change", () => list())
    name.addEventListener("input", () => { const node = flatten(model).find(node => node.attrs.id === pick.value); if (!node) return; node.attrs.name = name.value; pick.selectedOptions[0].textContent = name.value || node.attrs.id; workspace.refresh(); changed() })
    mini.addEventListener("click", event => { const id = (event.target as Element).closest<HTMLElement>("[data-map-id]")?.dataset.mapId; if (id && flatten(model).some(node => node.attrs.id === id)) list(id) })
    list()
    mini.addEventListener("keydown", event => { if (event.key === "Escape") event.stopPropagation() })
    return { element, read(): Content_Block { model.attrs.drawing = JSON.stringify(figure_drawing(JSON.stringify(workspace.snapshot()))); return draft }, dispose: () => workspace.dispose() }
}
