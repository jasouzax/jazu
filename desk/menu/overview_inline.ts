/** Editable inline trees keep XML order and preserve catalog references as inert tokens. */
import type { Content_Block } from "../../shared/content/editor.ts"

const tags: Record<string, string> = { b: "b", i: "i", u: "u", tt: "code", sc: "span", sub: "sub", sup: "sup", a: "span", br: "br", p: "p", li: "li", line: "li", ol: "ol", ul: "ul" }
export const visual_block = (block: Content_Block) => ["p", "blockquote", "ref", "note", "header", "keywords", "abstract", "ol", "ul", "code"].includes(block.tag)

export function inline_field(block: Content_Block, document: Document): HTMLElement {
    const field = document.createElement(block.tag === 'ul' ? 'ul' : ['ol', 'code'].includes(block.tag) ? 'ol' : 'div')
    field.dataset.blockKind = block.tag
    field.className = "desk_overview_inline"; field.setAttribute("contenteditable", "true"); field.setAttribute("role", "textbox"); field.setAttribute("aria-multiline", "true")
    function append(parent: HTMLElement, node: Content_Block): void {
        for (const part of node.parts ?? [node.text, ...node.children.map((_, index) => index)]) {
            if (typeof part === "string") { if (part) parent.append(document.createTextNode(part)); continue }
            const child = node.children[part]; if (!child) continue
            const element = document.createElement(tags[child.tag] ?? "span")
            if (tags[child.tag]) {
                element.dataset.inlineTag = child.tag; element.dataset.inlineAttrs = JSON.stringify(child.attrs)
                if (child.tag === 'line') element.style.marginInlineStart = `${Math.min(8, Math.max(0, Number(child.attrs.indent) || 0)) * 1.2}em`
                append(element, child)
            } else {
                element.setAttribute("contenteditable", "false"); element.dataset.inlineToken = JSON.stringify(child)
                element.className = "desk_overview_token"; element.textContent = child.attrs.ref || child.attrs.name || child.text || child.tag
            }
            parent.append(element)
        }
    }
    append(field, block)
    return field
}

export function inline_block(field: HTMLElement, original: Content_Block): Content_Block {
    function read(parent: Node, tag: string, attrs: Record<string, string>): Content_Block {
        const children: Content_Block[] = [], parts: (string | number)[] = []
        for (const node of [...parent.childNodes]) {
            if (node.nodeType === 3) { parts.push(node.textContent ?? ""); continue }
            if (node.nodeType !== 1) continue
            const element = node as HTMLElement
            if (element.dataset.inlineToken) { parts.push(children.length); children.push(JSON.parse(element.dataset.inlineToken)); continue }
            const container_child = ['DIV', 'P', 'LI'].includes(element.tagName) ? ({ abstract: 'p', ol: 'li', ul: 'li', code: 'line' } as Record<string, string>)[tag] : undefined
            const kind = element.dataset.inlineTag || container_child || ({ B: "b", STRONG: "b", I: "i", EM: "i", U: "u", CODE: "tt", BR: "br" } as Record<string, string>)[element.tagName]
            if (kind && tags[kind]) {
                parts.push(children.length); children.push(read(element, kind, JSON.parse(element.dataset.inlineAttrs || "{}")))
            } else {
                const nested = read(element, tag, {})
                if (["DIV", "P"].includes(element.tagName) && parts.length) { parts.push(children.length); children.push({ tag: 'br', attrs: {}, text: '', children: [] }) }
                for (const part of nested.parts!) { if (typeof part === "string") parts.push(part); else { parts.push(children.length); children.push(nested.children[part]) } }
            }
        }
        return { tag, attrs: { ...attrs }, text: parts.filter(part => typeof part === "string").join(""), children, parts }
    }
    const result = read(field, original.tag, original.attrs)
    const item_tag = ({ abstract: 'p', ol: 'li', ul: 'li', code: 'line' } as Record<string, string>)[original.tag]
    if (!item_tag) return result
    // Chromium may put the first typed line directly in the root before creating DIVs on Enter.
    const children: Content_Block[] = []
    let pending: (string | Content_Block)[] = []
    const flush = () => {
        if (!pending.length) return
        if (!pending.some(part => typeof part !== 'string' || part.trim().length > 0)) { pending = []; return }
        const parts: (string | number)[] = [], inline: Content_Block[] = []
        for (const part of pending) { if (typeof part === 'string') parts.push(part); else { parts.push(inline.length); inline.push(part) } }
        children.push({ tag: item_tag, attrs: {}, text: parts.filter(part => typeof part === 'string').join(''), children: inline, parts }); pending = []
    }
    for (const part of result.parts!) {
        const node = typeof part === 'number' ? result.children[part] : part
        if (typeof node !== 'string' && node.tag === item_tag) { flush(); children.push(node) }
        else pending.push(node)
    }
    flush()
    return { ...result, text: '', parts: undefined, children }
}
