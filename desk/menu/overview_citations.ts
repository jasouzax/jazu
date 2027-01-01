/** Inline research citations and footnotes. The paper catalog owns identity/numbering;
 * this field-scoped picker only edits inert tokens and never fetches private papers. */
import type { Content_Block } from "../../shared/content/editor.ts"
import { build_paper, resolve_cite, cite_text, plain_text, type paper_source, type paper_entry } from "../../shared/research/paper.ts"
import { inline_field, inline_block } from "./overview_inline.ts"
import { state, text } from "../index.ts"

const t = (key: string) => text(`site_overview_${key}`)
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, class_name = "") => { const node = document.createElement(tag); node.className = class_name; return node }
const button = (label: string, action: () => void) => { const node = el("button"); node.type = "button"; node.textContent = label; node.addEventListener("click", action); return node }
const icon_names: Record<string, string> = { ref: "link_out", note: "note", equ: "code", code: "code", fig: "image", table: "file_table", ol: "menu", project: "project", paper: "page" }

export function citation_field(field: HTMLElement, toolbar: HTMLElement, source: () => paper_source, others: () => paper_source[], changed: () => void) {
    const controller = new AbortController(), { signal } = controller
    let saved_range: Range | undefined, picker: HTMLElement | undefined, footnote: HTMLElement | undefined
    let finish_note: (() => void) | undefined
    const lookup = (id: string) => others().find(paper => paper.id === id)
    const remember = () => { const selection = window.getSelection(); if (selection?.rangeCount && field.contains(selection.getRangeAt(0).commonAncestorContainer)) saved_range = selection.getRangeAt(0).cloneRange() }
    document.addEventListener("selectionchange", remember, { signal })
    function label(token: Content_Block): string {
        const paper = build_paper(source())
        if (token.tag === "cite") { const result = resolve_cite(paper, token.attrs.ref, lookup); return result.ok ? cite_text(result.target, token.attrs) : token.attrs.ref }
        const entry = paper.by_id.get(token.attrs.id)
        return `${t(token.tag === "note" ? "footnote" : "reference")} ${entry?.number || ""}`.trim()
    }
    function refresh(): void {
        for (const span of field.querySelectorAll<HTMLElement>("[data-inline-token]")) {
            const token = JSON.parse(span.dataset.inlineToken!) as Content_Block
            if (!["cite", "note", "ref"].includes(token.tag)) continue
            span.textContent = label(token); span.tabIndex = 0; span.setAttribute("role", "button"); span.ariaLabel = `${t("edit")}: ${span.textContent}`
        }
    }
    const close_picker = (focus?: HTMLElement) => { picker?.remove(); picker = undefined; focus?.focus() }
    function put(token: Content_Block, existing?: HTMLElement): HTMLElement | undefined {
        if (existing) { existing.dataset.inlineToken = JSON.stringify(token); changed(); refresh(); return existing }
        const editor = saved_range?.startContainer.parentElement?.closest<HTMLElement>('[contenteditable="true"]') || (field.matches('[contenteditable="true"]') ? field : field.querySelector<HTMLElement>('[contenteditable="true"]'))
        if (!editor) return
        editor.focus()
        const range = saved_range && field.contains(saved_range.commonAncestorContainer) ? saved_range : document.createRange()
        if (range !== saved_range) { range.selectNodeContents(editor); range.collapse(false) }
        const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
        const span = el("span", "desk_overview_token"), key = crypto.randomUUID()
        span.contentEditable = "false"; span.dataset.inlineToken = JSON.stringify(token); span.dataset.citationKey = key; span.textContent = token.attrs.ref || t("footnote")
        document.execCommand("insertHTML", false, span.outerHTML)
        const inserted = field.querySelector<HTMLElement>(`[data-citation-key="${key}"]`)
        changed(); refresh(); remember()
        return inserted || undefined
    }
    function edit_note(marker: HTMLElement): void {
        finish_note?.(); close_picker()
        const original = JSON.parse(marker.dataset.inlineToken!) as Content_Block
        const pane = footnote = el("div", "desk_overview_footnote"), input = inline_field(original, document)
        input.ariaLabel = t(original.tag === "ref" ? "reference" : "footnote")
        const tools = el("div", "desk_overview_format")
        tools.append(el("span")); tools.firstElementChild!.textContent = label(original)
        for (const [glyph, command] of [["B", "bold"], ["I", "italic"], ["U", "underline"]]) {
            const control = button(glyph, () => document.execCommand(command)); control.ariaLabel = text(`map_text_${command}`)
            control.addEventListener("pointerdown", event => event.preventDefault()); tools.append(control)
        }
        const update = () => { marker.dataset.inlineToken = JSON.stringify(inline_block(input, original)); changed() }
        finish_note = () => { update(); pane.remove(); footnote = undefined; finish_note = undefined; refresh() }
        const done = button(t("apply"), () => { finish_note?.(); marker.focus() })
        input.addEventListener("input", update)
        input.addEventListener("paste", event => { event.preventDefault(); document.execCommand("insertText", false, event.clipboardData?.getData("text/plain") || "") })
        pane.addEventListener("keydown", event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish_note?.(); marker.focus() } })
        pane.append(tools, input, done); field.after(pane); input.focus()
    }
    function open(existing?: HTMLElement): void {
        finish_note?.(); close_picker(); remember()
        const previous = existing?.dataset.inlineToken ? JSON.parse(existing.dataset.inlineToken) as Content_Block : undefined
        if (previous && ["note", "ref"].includes(previous.tag)) { edit_note(existing!); return }
        const menu = picker = el("div", "desk_overview_citations"), search = el("input"), navigation = el("div", "desk_overview_citation_path"), list = el("div", "desk_overview_citation_items")
        menu.setAttribute("role", "dialog"); menu.ariaLabel = t("citation")
        search.type = "search"; search.ariaLabel = search.placeholder = t("citation_search")
        const prefix = el("input"), prefix_label = el("label", "desk_overview_citation_prefix")
        prefix.type = "checkbox"; prefix.checked = previous ? previous.attrs.prefix !== undefined : true
        prefix_label.append(prefix, t("citation_prefix"))
        const local = source(), stack: { title: string, paper?: paper_source, kind?: "project" | "note", entry?: paper_entry, path?: string }[] = [{ title: local.name, paper: local }]
        const choose = (paper: paper_source, entry: paper_entry, item?: string) => {
            const attrs: Record<string, string> = { ref: `${paper.id === local.id ? "" : `${paper.id}#`}${entry.id}${item ? `:${item}` : ""}`, caption: prefix.checked ? "true" : "false" }
            if (prefix.checked) attrs.prefix = "true"
            const marker = put({ tag: "cite", attrs, text: "", children: [] }, existing)
            close_picker(marker)
        }
        function row(kind: string, title: string, action: () => void): void {
            if (search.value && !title.toLocaleLowerCase().includes(search.value.toLocaleLowerCase())) return
            const control = button(title, action), icon = el("span", "desk_files_icon")
            icon.ariaHidden = "true"; icon.textContent = state.data?.icons?.[icon_names[kind] || "file"] || state.data?.icons?.file || ""
            control.prepend(icon); list.append(control)
        }
        function draw(): void {
            const at = stack.at(-1)!
            navigation.replaceChildren()
            if (stack.length > 1) navigation.append(button(`← ${t("citation_back")}`, () => { stack.pop(); search.value = ""; draw(); search.focus() }))
            const path = el("span"); path.textContent = stack.map(item => item.title).join(" / "); navigation.append(path)
            list.replaceChildren()
            if (at.kind) {
                for (const paper of others().filter(paper => paper.id !== local.id && (at.kind === "note" ? paper.id.startsWith("notes/") : !paper.id.startsWith("notes/")))) row(at.kind, paper.name, () => { stack.push({ title: paper.name, paper }); search.value = ""; draw() })
            } else if (at.entry && at.paper) {
                const entry = at.entry, paper = at.paper
                row(entry.kind, t("citation_select") + ": " + cite_text({ paper: build_paper(paper), entry, foreign: false, item: at.path }, { prefix: prefix.checked ? "true" : undefined, caption: prefix.checked ? "true" : "false" }), () => choose(paper, entry, at.path))
                const paths = [...new Set(entry.items.values())]
                for (const item of paths.filter(path => at.path ? path.startsWith(at.path + ".") && path.slice(at.path.length + 1).indexOf(".") < 0 : !path.includes("."))) row(entry.kind, `${item} ${item_text(entry, item)}`, () => { stack.push({ title: item, paper, entry, path: item }); search.value = ""; draw() })
            } else if (at.paper) {
                const paper = build_paper(at.paper)
                if (stack.length === 1) {
                    row("note", t("new_footnote"), () => { const marker = put({ tag: "note", attrs: { id: `note-${crypto.randomUUID()}` }, text: "", children: [] }, existing); close_picker(); if (marker) edit_note(marker) })
                    row("project", t("other_project"), () => { stack.push({ title: t("other_project"), kind: "project" }); search.value = ""; draw() })
                    row("note", t("other_note"), () => { stack.push({ title: t("other_note"), kind: "note" }); search.value = ""; draw() })
                }
                for (const entry of paper.entries) row(entry.kind, cite_text({ paper, entry, foreign: false }, { prefix: prefix.checked ? "true" : undefined, caption: prefix.checked ? "true" : "false" }) + (entry.kind === "ref" || entry.kind === "note" ? ` ${entry.name}` : ""), () => { if (entry.items.size) { stack.push({ title: entry.name || entry.id, paper: at.paper, entry }); search.value = ""; draw() } else choose(at.paper!, entry) })
            }
            if (!list.childElementCount) { const empty = el("p"); empty.textContent = t("citation_empty"); list.append(empty) }
        }
        search.addEventListener("input", draw); prefix.addEventListener("change", draw)
        menu.addEventListener("keydown", event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close_picker(existing || add) } })
        menu.append(search, navigation, prefix_label, list, button(text("site_cancel"), () => close_picker(existing || add)))
        toolbar.after(menu); draw(); search.focus()
    }
    const add = button(t("citation"), () => open()); add.className = "desk_overview_citation_add"
    add.addEventListener("pointerdown", event => { remember(); event.preventDefault() }); toolbar.append(add)
    field.addEventListener("click", event => { const token = (event.target as Element).closest<HTMLElement>("[data-inline-token]"); if (token && ["cite", "note", "ref"].includes(JSON.parse(token.dataset.inlineToken!).tag)) { event.preventDefault(); open(token) } }, { signal })
    field.addEventListener("keydown", event => { const token = (event.target as Element).closest<HTMLElement>("[data-inline-token]"); if (token && ["Enter", " "].includes(event.key)) { event.preventDefault(); event.stopPropagation(); open(token) } }, { signal })
    refresh()
    return { apply() { finish_note?.() }, dispose() { controller.abort(); picker?.remove(); footnote?.remove() } }
}

function item_text(entry: paper_entry, path: string): string {
    if (entry.kind === "code") return plain_text(entry.node.children.filter(node => node.tag === "line")[Number(path) - 1])
    let node = entry.node
    const parts = path.split(".")
    for (const [index, part] of parts.entries()) {
        const item = node.children.filter(child => child.tag === "li")[Number(part) - 1]
        if (!item) return ""
        if (index === parts.length - 1) return plain_text(item).slice(0, 100)
        node = item.children.find(child => child.tag === "ol" || child.tag === "ul") || item
    }
    return plain_text(node).slice(0, 100)
}
