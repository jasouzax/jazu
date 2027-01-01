/** Editor content blocks <-> XML source. */
import type { xml_node } from "../../../shared/content/xml.ts"
import type { Content_Block } from "../../../shared/content/editor.ts"

export const escape_xml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\ufdd0/g, "&#91;")
export function serialize_content(node: Content_Block): string {
    const attrs = Object.entries(node.attrs).map(([key, value]) => ` ${key}="${escape_xml(value).replace(/[\r\n\t]/g, char => `&#${char.charCodeAt(0)};`)}"`).join("")
    const parts = node.parts ?? [node.text, ...node.children.map((_, index) => index)]
    const body = parts.map(part => typeof part === "string" ? escape_xml(part) : node.children[part] ? serialize_content(node.children[part]) : "").join("")
    return body ? `<${node.tag}${attrs}>${body}</${node.tag}>` : `<${node.tag}${attrs}/>`
}
export function portable(node: xml_node): Content_Block { return { tag: node.tag, attrs: node.attrs, text: node.text, parts: node.parts, children: node.children.map(portable) } }
export function check_block(value: Content_Block, depth = 0): void {
    if (depth > 24 || !value || typeof value !== "object" || !/^[a-z][a-z0-9_-]*$/.test(value.tag) || typeof value.text !== "string" || !value.attrs || Array.isArray(value.attrs) || !Array.isArray(value.children) || value.children.length > 2048) throw new Error("Invalid content block")
    for (const [name, text] of Object.entries(value.attrs)) if (!/^[a-z][a-z0-9_-]*$/.test(name) || typeof text !== "string") throw new Error("Invalid block attribute")
    if (value.parts && (!Array.isArray(value.parts) || value.parts.some(part => typeof part !== "string" && (!Number.isInteger(part) || part < 0 || part >= value.children.length)))) throw new Error("Invalid block text")
    for (const child of value.children) check_block(child, depth + 1)
}
