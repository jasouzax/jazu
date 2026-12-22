import { realpathSync } from "node:fs"
import type { xml_node } from "../../../shared/content/xml.ts"
import { content_file } from "../resources.ts"
import { figure_drawing } from "../../../shared/research/drawing.ts"
export function private_resources(content_dir: string, roots: xml_node[], hidden = new Set<string>()): Set<string> {
    const visit = (node: xml_node, private_parent: boolean, confidential: boolean): void => {
        const private_node = private_parent || node.attrs.private === "true", protected_page = confidential || node.attrs.confidential === "true"
        const protected_window = protected_page && node.tag === "window" && !/^(?:image|audio|video)\//.test(node.attrs.type ?? "")
        if (private_node || protected_window) for (const key of ["path", "media", "poster", "image", "profile", "cover", "photo", "audio", ...(node.tag === "fig" ? ["src"] : []), ...(node.tag === "plugin" ? ["client", "server"] : [])]) {
            const file = node.attrs[key] ? content_file(content_dir, node.attrs[key], node.file) : null
            if (file) hidden.add(realpathSync(file))
        }
        if (private_node && node.tag === "map" && node.attrs.drawing) {
            try { for (const item of figure_drawing(node.attrs.drawing).decorations) {
                const file = item.image ? content_file(content_dir, item.image, node.file) : null
                if (file) hidden.add(realpathSync(file))
            } } catch { /* Schema validation reports malformed drawings before publication. */ }
        }
        node.children.forEach(child => visit(child, private_node, protected_page))
    }
    roots.forEach(node => visit(node, false, false)); return hidden
}
