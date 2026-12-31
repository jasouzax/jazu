/** Convert explicit window snapshots into inert paper blocks. This never runs programs or reads resources. */
import type { xml_node } from "../content/xml.ts"
export type Window_Snapshot = { mime: string, text?: string, image?: string, code?: boolean }
export function paper_windows(root: xml_node): xml_node[] {
    const windows: xml_node[] = []
    const visit = (node: xml_node) => { if (node.tag === "window") windows.push(node); else node.children.forEach(visit) }
    visit(root); return windows
}
export function project_windows(root: xml_node, snapshot: (id: string, window: xml_node) => Window_Snapshot | undefined): xml_node {
    const windows = new Map(paper_windows(root).map((node, index) => [node.attrs.id || `window-${index}`, node]))
    const visit = (node: xml_node, parent: xml_node | null): xml_node => {
        const copy = { ...node, attrs: { ...node.attrs }, children: [] as xml_node[], parent }
        const window = windows.get(node.attrs.window), value = window && snapshot(node.attrs.window, window)
        if (value && ["code", "fig", "table"].includes(node.tag)) {
            const code = value.code ?? (node.tag === "code")
            copy.tag = code ? "code" : "fig"; delete copy.attrs.window
            if (code && value.text !== undefined) copy.children = value.text.split(/\r?\n/).map(text => ({ tag: "line", attrs: { source: "true" }, text, children: [], file: node.file, line: node.line, parent: copy }))
            else if (value.image) { copy.attrs.src = value.image; copy.children = [] }
            else if (value.text !== undefined) { copy.attrs["window-text"] = value.text; copy.children = [] }
            else copy.children = node.children.map(child => visit(child, copy))
            copy.parts = undefined; copy.text = ""
        } else copy.children = node.children.map(child => visit(child, copy))
        return copy
    }
    return visit(root, null)
}
