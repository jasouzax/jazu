/* LaTeX formulas become MathML vnodes (temml), so static HTML and the live desk render alike. */
import temml from "temml"
import type { vnode, child } from "../vnode/vnode.tsx"

const decode = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, name: string) => name[0] === "#" ? String.fromCodePoint(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : ({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" } as Record<string, string>)[name.toLowerCase()])
/** Parse the small, well-formed markup temml emits. */
export function markup_nodes(markup: string): child[] {
    const root: vnode = { tag: null, attrs: {}, children: [] }, stack = [root]
    for (const token of markup.match(/<[^>]+>|[^<]+/g) ?? []) {
        if (token[0] !== "<") { stack.at(-1)!.children.push(decode(token)); continue }
        if (token[1] === "/") { if (stack.length > 1) stack.pop(); continue }
        const [, tag, source] = token.match(/^<([A-Za-z][\w:-]*)([^>]*?)\/?>$/) ?? []
        if (!tag) continue
        const attrs: Record<string, string> = {}
        for (const [, name, value] of source.matchAll(/([\w:-]+)="([^"]*)"/g)) if (!/^on/i.test(name)) attrs[name] = decode(value)
        const node: vnode = { tag, attrs, children: [] }
        stack.at(-1)!.children.push(node)
        if (!token.endsWith("/>")) stack.push(node)
    }
    return root.children
}
export function math_nodes(source: string, display: boolean): child[] {
    try { return markup_nodes(temml.renderToString(source, { displayMode: display, throwOnError: true, annotate: false, trust: false })) }
    catch { return [{ tag: "code", attrs: { class: "research_paper_math_error" }, children: [source] }] }
}
export function math_valid(source: string): boolean {
    try { temml.renderToString(source, { throwOnError: true, trust: false }); return true } catch { return false }
}
