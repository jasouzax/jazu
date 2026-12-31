/* Nested note identities remain sibling-relative in XML and absolute in generated routes. */
import type { xml_node } from "../../shared/content/xml.ts"

export function note_id(node: xml_node): string {
    return node.parent?.tag === "note" ? `${note_id(node.parent)}/${node.attrs.id}` : node.attrs.id
}

export function public_notes(node: xml_node, lang: string): xml_node[] {
    if (node.attrs.private === "true") return []
    node.attrs.lang ??= lang
    node.children = node.children.filter(child => child.attrs.private !== "true")
    return [node, ...node.children.filter(child => child.tag === "note").flatMap(child => public_notes(child, node.attrs.lang))]
}
