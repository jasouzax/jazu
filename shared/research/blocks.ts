/* Research blocks as the Overview editor handles them: portable trees, XML text and starter templates. */
import { parse_xml, type xml_node } from "../content/xml.ts"
import type { Content_Block } from "../content/editor.ts"
import type { paper_source } from "./paper.ts"

const escape_text = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const escape_attr = (value: string) => escape_text(value).replace(/"/g, "&quot;").replace(/[\r\n\t]/g, char => `&#${char.charCodeAt(0)};`)
export const to_block = (node: xml_node): Content_Block => ({ tag: node.tag, attrs: { ...node.attrs }, text: node.text, parts: node.parts, children: node.children.map(to_block) })
/** Serialize a block, keeping text and child order (parts) so mixed paragraphs survive a round trip. */
export function block_xml(block: Content_Block): string {
    const attrs = Object.entries(block.attrs ?? {}).map(([name, value]) => ` ${name}="${escape_attr(value)}"`).join("")
    const parts = block.parts ?? [block.text ?? "", ...block.children.map((_, index) => index)]
    const body = parts.map(part => typeof part === "string" ? escape_text(part) : block.children[part] ? block_xml(block.children[part]) : "").join("")
    return body ? `<${block.tag}${attrs}>${body}</${block.tag}>` : `<${block.tag}${attrs}/>`
}
/** Parse editor text into one or more sibling blocks; throws on malformed XML. */
export function xml_blocks(text: string): Content_Block[] {
    const roots = parse_xml(`<research>${text}</research>`, "block.xml")
    return roots[0].children.map(to_block)
}
export const block_kinds = ["p", "blockquote", "point", "equ", "fig", "table", "code", "ol", "window"] as const
export type block_kind = typeof block_kinds[number]
/** Universal Project Framework: identifiers resolve through the editor's translated labels. */
export const section_templates: Record<string, readonly string[]> = {
    introduction: ['history', 'catalyst', 'premise', 'objectives', 'value'],
    framework: ['design', 'resources', 'implementation'],
    results: [],
    discussion: ['evaluation', 'context', 'constraints', 'future'],
}
export function empty_block(kind: string): Content_Block {
    const child = kind === 'abstract' ? 'p' : kind === 'ol' ? 'li' : kind === 'code' ? 'line' : kind === 'fig' ? 'map' : ''
    return { tag: kind, attrs: kind === 'point' ? { name: '' } : {}, text: '', children: child ? [empty_block(child)] : [] }
}
export const templates: Record<block_kind, string> = {
    window: '<window id="example" type="text/plain" data="" edit="true"/>',
    p: "<p>Text</p>",
    blockquote: "<blockquote>Text</blockquote>",
    point: '<point name="New section"><p>Text</p></point>',
    equ: '<equ id="" name="Equation">x^2</equ>',
    fig: '<fig name="Figure"><map/></fig>',
    table: '<table name="Table"><tr><th>Header</th><th>Header</th></tr><tr><td>Cell</td><td>Cell</td></tr></table>',
    code: '<code name="Algorithm"><line>procedure NAME</line><line indent="1">step</line><line>end procedure</line></code>',
    ol: '<ol name="List"><li>Item</li></ol>',
}
/** A renderable paper from blocks received from the editor. */
export function blocks_source(id: string, name: string, blocks: Content_Block[], authors?: string[], kind: "project" | "note" = "project"): paper_source {
    const node = parse_xml(`<research kind="${kind}">${blocks.map(block_xml).join("")}</research>`, "live.xml")[0]
    return { id: kind === "note" ? `notes/${id}` : id, name, private: true, node, authors }
}

/** Normalize authored note windows/scenes into its one free-form Overview body until explicitly saved as research. */
export function note_research(note: xml_node): xml_node {
    const authored = note.children.find(node => node.tag === "research")
    if (authored) return { ...authored, attrs: { ...authored.attrs, kind: "note" } }
    const blocks: Content_Block[] = []
    let window_index = 0
    const paragraph = (text: string, bold = false) => { if (text) blocks.push({ tag: "p", attrs: {}, text: bold ? "" : text, children: bold ? [{ tag: "b", attrs: {}, text, children: [] }] : [] }) }
    const visit = (parent: xml_node) => {
        const siblings = new Map<xml_node, number>()
        for (const node of parent.children) {
            if (node.tag === "window") {
                const block = to_block(node), index = ++window_index
                if (block.attrs.split) block.attrs.split = String(siblings.get(parent.children.filter(child => child.tag === "window")[Number(block.attrs.split) - 1]))
                block.attrs.id ||= "note-window-" + index
                siblings.set(node, index); blocks.push(block)
            } else if (node.tag === "scene") {
                paragraph(node.attrs.name, true); paragraph(node.attrs.script || node.text.trim())
                // Match the scene player's publication boundary; network-only media stays outside the note projection.
                if (node.attrs.image && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(node.attrs.image)) blocks.push({ tag: "fig", attrs: { src: node.attrs.image, name: node.attrs.name }, text: "", children: [] })
                visit(node)
            }
        }
    }
    visit(note)
    return blocks_source(note.attrs.id, note.attrs.name, blocks, undefined, "note").node
}
