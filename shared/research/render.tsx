/* The research paper as semantic HTML (h1 title, h2 to h6 points). One renderer serves the static print
 * built from XML and the live, single-column Overview view; layout (two columns, A4) is pure CSS. */
import { jsx, fragment, raw_text, type vnode, type child } from "../vnode/vnode.tsx"
import type { xml_node } from "../content/xml.ts"
import { block_equation, research_inline_parents } from "../content/research_body.ts"
import { build_paper, cite_text, labeled_list, letters, paper_of, plain_text, resolve_cite, roman, type paper, type paper_entry, type paper_lookup, type paper_source } from "./paper.ts"
import { math_nodes } from "./math.ts"
import { paper_windows, project_windows, type Window_Snapshot } from "./window.ts"
import { map_diagram } from "./diagram.tsx"

export type paper_env = { lookup: paper_lookup, label: (key: string) => string, math?: typeof math_nodes, print?: boolean, lang?: string, live?: boolean, mark?: boolean, editing?: boolean, snapshot?: (id: string, window: xml_node) => Window_Snapshot | undefined, window?: (node: xml_node, index: number) => child, unresolved?: (label: string, where: xml_node) => void }
type ctx = { paper: paper, env: paper_env, anchor: string, windows: xml_node[] }
const slug = (value: string) => value.replace(/[^A-Za-z0-9_-]+/g, "-")
const block_anchor = (ctx: ctx, entry: paper_entry) => `${ctx.anchor}-${slug(entry.id)}`
const list_anchor = (ctx: ctx, entry: paper_entry) => `${ctx.anchor}-list-${slug(entry.id)}`
const entry_of = (ctx: ctx, node: xml_node) => ctx.paper.entries.find(entry => entry.node === node)

function squeeze(items: child[]): child[] {
    const out = items.slice()
    const first = out.findIndex(item => typeof item !== "string" || item.trim()), last = out.length - 1 - [...out].reverse().findIndex(item => typeof item !== "string" || item.trim())
    return out.map((item, index) => typeof item !== "string" ? item : index < first ? "" : index > last ? "" : index === first ? item.replace(/^\s+/, "") : index === last ? item.replace(/\s+$/, "") : item)
}
function inline(node: xml_node, ctx: ctx): child[] {
    const out: child[] = []
    for (const part of node.parts ?? [node.text, ...node.children.map((_, index) => index)]) {
        if (typeof part === "string") { out.push(part.replace(/\s+/g, " ")); continue }
        const child = node.children[part]
        if (child) out.push(inline_node(child, ctx))
    }
    return squeeze(out)
}
function cite(node: xml_node, ctx: ctx): child {
    const result = resolve_cite(ctx.paper, node.attrs.ref, ctx.env.lookup)
    if (!result.ok && ctx.env.live && node.attrs.ref.includes("#")) return <span class="research_paper_cite" data-cite-ref={node.attrs.ref}>{node.attrs.ref}</span>
    if (!result.ok) { ctx.env.unresolved?.(result.label, node); return <b class="research_paper_cite research_paper_missing">{result.label}</b> }
    const { entry, paper, foreign } = result.target
    const text = cite_text(result.target, node.attrs)
    if (foreign && paper.source.url) return <a class="research_paper_cite" data-cite-ref={node.attrs.ref} href={`${paper.source.url}#research-view-${entry?.kind === "ref" || entry?.kind === "note" ? "list-" : ""}${entry ? slug(entry.id) : "title"}`}>{text}</a>
    if (foreign || !entry) return <span class="research_paper_cite">{text}</span>
    const href = `#${entry.kind === "ref" || entry.kind === "note" ? list_anchor(ctx, entry) : block_anchor({ ...ctx, paper }, entry)}`
    return <a class="research_paper_cite" data-cite-ref={node.attrs.ref} href={href}>{text}</a>
}
function inline_node(node: xml_node, ctx: ctx): child {
    const body = () => inline(node, ctx)
    switch (node.tag) {
        case "b": return <b>{body()}</b>
        case "i": return <i>{body()}</i>
        case "u": return <u>{body()}</u>
        case "sc": return <span class="research_paper_sc">{body()}</span>
        case "tt": return <code>{body()}</code>
        case "sub": return <sub>{body()}</sub>
        case "sup": return <sup>{body()}</sup>
        case "br": return <br />
        case "a": return <a href={node.attrs.href}>{body()}</a>
        case "cite": return cite(node, ctx)
        case "equ": return <span class="research_paper_math">{(ctx.env.math ?? math_nodes)(node.text, false)}</span>
        case "ref": case "note": {
            const entry = entry_of(ctx, node)
            if (!entry) return null
            const prefix = node.attrs.prefix !== undefined ? `${node.attrs.prefix || entry.prefix} ` : ""
            return <a class={`research_paper_${node.tag}`} id={`${ctx.anchor}-${slug(entry.id)}`} href={`#${list_anchor(ctx, entry)}`}>{prefix}{node.tag === "ref" ? `[${entry.number}]` : <sub>{entry.number}</sub>}</a>
        }
        default: return body()
    }
}
const label_of = (entry: paper_entry) => entry.labeled ? `${entry.prefix} ` : ""
function block_equ(node: xml_node, ctx: ctx): child {
    const entry = entry_of(ctx, node)!
    return <div class="research_paper_equ" id={block_anchor(ctx, entry)}><span class="research_paper_equ_math">{(ctx.env.math ?? math_nodes)(node.text, true)}</span><span class="research_paper_equ_label">{label_of(entry)}({entry.number})</span></div>
}
function figure(node: xml_node, ctx: ctx): child {
    const entry = entry_of(ctx, node)!, map = node.children.find(child => child.tag === "map")
    const alt = node.attrs.alt || node.attrs.name || ""
    return (
        <figure class={node.attrs.wide === "true" ? "research_paper_fig research_paper_wide" : "research_paper_fig"} id={block_anchor(ctx, entry)}>
            <div class="research_paper_fig_body">{node.attrs["window-text"] !== undefined ? <pre class="research_window_text">{node.attrs["window-text"]}</pre> : map ? map_diagram(map, alt, `${ctx.anchor}-arrow-${slug(entry.id)}`) : node.attrs.src ? <img src={node.attrs.src} alt={alt} /> : <pre class="research_window_text"/>}</div>
            <figcaption><i>{entry.prefix} {entry.number}.{node.attrs.name ? ` ${node.attrs.name}` : ""}</i></figcaption>
        </figure>
    )
}
function table(node: xml_node, ctx: ctx): child {
    const entry = entry_of(ctx, node)!
    const cell = (cell: xml_node) => { const Tag = cell.tag; return <Tag colspan={cell.attrs.colspan} class={cell.attrs.align ? `research_paper_${cell.attrs.align}` : undefined}>{inline(cell, ctx)}</Tag> }
    return (
        <div class={node.attrs.wide === "true" ? "research_paper_table research_paper_wide" : "research_paper_table"} id={block_anchor(ctx, entry)}>
            <table>
                <caption><span class="research_paper_caption_label">{entry.prefix} {entry.number}</span>{node.attrs.name ? <span class="research_paper_caption_name">{node.attrs.name}</span> : null}</caption>
                <tbody>{node.children.filter(row => row.tag === "tr").map(row => <tr>{row.children.map(cell)}</tr>)}</tbody>
            </table>
        </div>
    )
}
function algorithm(node: xml_node, ctx: ctx): child {
    const entry = entry_of(ctx, node)!
    return (
        <figure class="research_paper_code" id={block_anchor(ctx, entry)}>
            <figcaption><b>{entry.prefix} {entry.number}</b>{node.attrs.name ? <span> : {node.attrs.name}</span> : null}</figcaption>
            <ol>{node.children.filter(line => line.tag === "line").map((line, index) => <li data-indent={line.attrs.indent || "0"} id={line.attrs.id ? `${block_anchor(ctx, entry)}-${slug(line.attrs.id)}` : undefined}><span class="research_paper_line_number">{index + 1}:</span><span>{line.attrs.source === "true" ? line.text : inline(line, ctx)}</span></li>)}</ol>
        </figure>
    )
}
function items(list: xml_node, ctx: ctx, base: string, numbered: boolean): child {
    let count = 0
    const Tag = numbered || list.tag === "ol" ? "ol" : "ul"
    return (
        <Tag class={numbered ? "research_paper_numbered" : undefined}>{list.children.filter(item => item.tag === "li").map(item => {
            const path = `${base}${++count}`
            const content: child[] = [], nested: child[] = []
            for (const part of item.parts ?? [item.text, ...item.children.map((_, index) => index)]) {
                if (typeof part === "string") { content.push(part.replace(/\s+/g, " ")); continue }
                const inner = item.children[part]
                if (inner.tag === "ol" || inner.tag === "ul") nested.push(items(inner, ctx, `${path}.`, numbered))
                else if (inner.tag === "p") content.push(<span class="research_paper_item_p">{inline(inner, ctx)}</span>)
                else content.push(inline_node(inner, ctx))
            }
            return <li id={numbered && item.attrs.id ? `${ctx.anchor}-${slug(list.attrs.id ?? "")}-${slug(item.attrs.id)}` : undefined}>{numbered ? <span class="research_paper_item_number">{path}.</span> : null}{squeeze(content)}{nested}</li>
        })}</Tag>
    )
}
function list(node: xml_node, ctx: ctx): child {
    if (!labeled_list(node)) return items(node, ctx, "", false)
    const entry = entry_of(ctx, node)!
    return <div class="research_paper_list" id={block_anchor(ctx, entry)}><p class="research_paper_list_title"><i>{entry.prefix === "List" && !entry.labeled ? node.attrs.name ?? "" : entry.prefix}</i></p>{items(node, ctx, "", true)}</div>
}
const mark = (ctx: ctx, path: string, item: child, editable = true): child => {
    if ((ctx.env.live || ctx.env.mark) && item && typeof item === "object" && "attrs" in item) { item.attrs["data-sync"] = path; if (ctx.env.live && editable) item.attrs["data-block"] = path }
    return item
}
function window_slot(node: xml_node, ctx: ctx, path: string): vnode {
    const index = ctx.windows.indexOf(node), id = node.attrs.id || `window-${index}`
    return <div class="research_window_slot" data-overview-slot={id} data-window-attrs={JSON.stringify(node.attrs)} data-window-index={index} data-sync-window={path}>{ctx.env.window?.(node, index)}</div>
}
function block(child: xml_node, ctx: ctx, lead: boolean, path = ""): child[] {
    if (child.tag === "window") {
        if (ctx.env.print) return []
        const linked = child.attrs.id && (ctx.paper.source.node.children.some(node => node.attrs.window === child.attrs.id) || ctx.paper.entries.some(entry => entry.node.attrs.window === child.attrs.id))
        if (linked) return ctx.env.editing ? [mark(ctx, path, <p class="desk_overview_window_definition">{ctx.env.label("site_overview_window")}: {child.attrs.name || child.attrs.id}</p>)] : []
        return [mark(ctx, path, window_slot(child, ctx, path))]
    }
    const body = block_of(child, ctx, lead)
    const embedded = child.attrs.window && ctx.windows.find(node => node.attrs.id === child.attrs.window)
    if (embedded && !ctx.env.print) return [mark(ctx, path, <div class="research_window_block"><div class="research_window_fallback">{embedded.attrs.output !== undefined ? <pre class="research_window_text">{embedded.attrs.output}</pre> : body}</div>{window_slot(embedded, ctx, path)}</div>)]
    return body.map(item => mark(ctx, path, item))
}
function block_of(child: xml_node, ctx: ctx, lead: boolean): child[] {
    switch (child.tag) {
        case "p": return [<p class={lead ? "research_paper_lead" : undefined}>{inline(child, ctx)}</p>]
        case "blockquote": return [<blockquote class="research_paper_quote">{inline(child, ctx)}</blockquote>]
        case "equ": return block_equation(child) ? [block_equ(child, ctx)] : []
        case "fig": return [figure(child, ctx)]
        case "table": return [table(child, ctx)]
        case "code": return [algorithm(child, ctx)]
        case "ol": case "ul": return [list(child, ctx)]
        default: return []
    }
}
function heading(level: number, id: string, number: string, name: string): vnode {
    const Tag = `h${Math.min(level, 6)}`
    return <Tag class="research_paper_heading" id={id}>{number ? <span class="research_paper_number">{number}</span> : null}<span>{name}</span></Tag>
}
/** Points keep their authored order with the blocks beside them; depth 1 is I., depth 2 is A., deeper is unnumbered. */
function section(point: xml_node, ctx: ctx, depth: number, index: number, state: { lead: boolean, serial: number }, path: string): child {
    const number_mark = depth === 1 ? `${roman(index)}.` : depth === 2 ? `${letters(index)}.` : ""
    const id = `${ctx.anchor}-point-${slug(point.attrs.id ?? `n${++state.serial}`)}`
    let lead = depth === 1 && state.lead
    if (lead) state.lead = false
    let nested = 0
    const content = point.children.flatMap((child, at): child[] => {
        if (child.tag === "point") return [section(child, ctx, depth + 1, ++nested, state, `${path}.${at}`)]
        const out = block(child, ctx, lead && child.tag === "p", `${path}.${at}`)
        if (lead && child.tag === "p") lead = false
        return out
    })
    return <section class="research_paper_section" data-depth={depth} aria-labelledby={id}>{mark(ctx, path, heading(depth + 1, id, number_mark, point.attrs.name))}{content}</section>
}

function contents(ctx: ctx): child {
    const { label } = ctx.env, groups: [string, string, (entry: paper_entry) => child][] = [
        ["ref", "references", entry => <span><span class="research_paper_entry_number">[{entry.number}]</span> {inline(entry.node, ctx)}</span>],
        ["equ", "equations", entry => <span><span class="research_paper_entry_number">({entry.number})</span> {entry.name || <span class="research_paper_math">{(ctx.env.math ?? math_nodes)(entry.node.text, false)}</span>}</span>],
        ["code", "codes", entry => <span><span class="research_paper_entry_number">{`{${entry.number}}`}</span> {entry.name}</span>],
        ["fig", "figures", entry => <span><span class="research_paper_entry_number">{entry.number}.</span> {entry.name}</span>],
        ["table", "tables", entry => <span><span class="research_paper_entry_number">{entry.number}.</span> {entry.name}</span>],
        ["ol", "lists", entry => <span><span class="research_paper_entry_number">{entry.number}.</span> {entry.labeled ? `${entry.prefix}: ` : ""}{entry.name}</span>],
        ["note", "footnotes", entry => <span><span class="research_paper_entry_number">{entry.number}.</span> {inline(entry.node, ctx)}</span>],
    ]
    const shown = groups.filter(([kind]) => ctx.env.editing && kind === "ref" || ctx.paper.entries.some(entry => entry.kind === kind))
    if (!shown.length) return null
    const id = `${ctx.anchor}-contents`, base = ctx.paper.source.node.children.filter(child => child.tag === "point").length + 1
    return (
        <section class="research_paper_section research_paper_contents" data-depth="1" aria-labelledby={id}>
            {mark(ctx, "c", heading(2, id, `${roman(base)}.`, label("site_paper_contents")), false)}
            {shown.map(([kind, key, row], index) => {
                const hid = `${id}-${kind}`
                return <section class="research_paper_section" data-depth="2" data-catalog-kind={kind} aria-labelledby={hid}>{heading(3, hid, `${letters(index + 1)}.`, label(`site_paper_${key}`))}<ul class="research_paper_entries">{ctx.paper.entries.filter(entry => entry.kind === kind).map(entry => mark(ctx, `c.${ctx.paper.entries.indexOf(entry)}`, <li id={list_anchor(ctx, entry)} data-catalog-id={entry.id}>{row(entry)}</li>, false))}</ul></section>
            })}
        </section>
    )
}

export function render_paper(source: paper_source, env: paper_env, anchor = "research"): vnode {
    if (env.print && env.snapshot) source = { ...source, node: project_windows(source.node, env.snapshot) }
    const paper = paper_of(source)
    const ctx: ctx = { paper, env, anchor, windows: paper_windows(source.node) }, root = source.node
    const find = (tag: string) => root.children.find(child => child.tag === tag)
    const header = find("header"), abstract = find("abstract"), keywords = find("keywords")
    const abstract_text = abstract?.children.filter(item => item.tag === "p").map(item => inline(item, ctx))
    const title_id = `${anchor}-title`
    const state = { lead: true, serial: 0 }
    const running = header ? mark(ctx, String(root.children.indexOf(header)), <p class="research_paper_running">{inline(header, ctx)}</p>) : null
    const result = (
        <article class="research_paper" lang={env.lang} aria-labelledby={title_id} data-paper={source.id}>
            {env.print ? null : running}
            <header class="research_paper_head"><h1 id={title_id}>{source.name}</h1>{source.authors?.length ? <p class="research_paper_authors">{source.authors.map(value => {
                const named = /^(.+) <([^<>]+)>$/.exec(value)
                return <span class="research_paper_author">{named ? <><span>{named[1]}</span><span>{named[2]}</span></> : <span>{value}</span>}</span>
            })}</p> : null}</header>
            {abstract_text?.length ? mark(ctx, String(root.children.indexOf(abstract!)), <section class="research_paper_abstract" aria-label={env.label("site_paper_abstract")}><p><b><i>{env.label("site_paper_abstract")}—</i> {abstract_text.map((text, index) => [index ? " " : "", text])}</b></p></section>) : null}
            {keywords && (env.live || plain_text(keywords)) ? mark(ctx, String(root.children.indexOf(keywords)), <p class="research_paper_keywords"><b><i>{env.label("site_paper_keywords")}—</i> {plain_text(keywords)}</b></p>) : null}
            <div class="research_paper_body">{root.attrs.kind === "note" ? root.children.flatMap((node, index) => node.tag === "header" ? [] : block(node, ctx, false, String(index))) : root.children.flatMap((node, index) => node.tag === "window" ? block(node, ctx, false, String(index)) : node.tag === "point" ? [section(node, ctx, 1, root.children.filter(item => item.tag === "point").indexOf(node) + 1, state, String(index))] : [])}{contents(ctx)}</div>
        </article>
    )
    // Fixed elements with negative top offsets are misplaced by Chromium's paged columns. Both print engines support margin boxes.
    if (!env.print) return result
    const text = (header ? plain_text(header) : "").replace(/[\\"\n\r\f<>]/g, character => `\\${character.codePointAt(0)!.toString(16)} `)
    const margin = <style media="print">{raw_text(`@page { @top-left { content: "${text}"; font: bold 8pt/10pt "Times New Roman", Times, serif; vertical-align: bottom; padding-bottom: 2mm; } }`)}</style>
    return { tag: null, attrs: {}, children: [margin, result] }
}
export { build_paper, research_inline_parents }
