/** The Overview map as a research document: everyone reads the published paper; the owner and listed collaborators
 * (when the Editor node is active) get live block editing. Printing the open Overview uses the paper layout.
 */
import { text, app_modifier } from "../index.ts"
import { get_auth, type Auth_State } from "../work/sign.ts"
import { command } from "./sites.ts"
import { init_sync } from "./overview_sync.ts"
import { to_dom } from "../../shared/vnode/vnode.tsx"
import { render_paper, type paper_env } from "../../shared/research/render.tsx"
import { block_kinds, block_xml, blocks_source, templates, xml_blocks, empty_block, section_templates, type block_kind } from "../../shared/research/blocks.ts"
import type { Content_Block, Editor_Research } from "../../shared/content/editor.ts"
import { inline_field, inline_block, visual_block } from "./overview_inline.ts"
import { citation_field } from "./overview_citations.ts"
import { register_navigation_guard } from "../site/navigation.ts"
import { site_url } from "../site/root.ts"
import { structured_field, structured_block } from "./overview_fields.ts"
import { figure_drawing } from "../../shared/research/drawing.ts"
import { author_chips } from "./overview_members.ts"
import { overview_windows } from "./overview_windows.ts"
import type { Content_Member } from "../../shared/content/project_authors.ts"
import { project_visibility_control } from "./project_settings.ts"
import { project_id } from "./projects.ts"
import { mount_footer_editor, footer_group, footer_badge, change_count, view_source } from '../site/footer.ts'

type live = { resource_paths?: Record<string, string>, kind: "project" | "note", editable: boolean, members: Content_Member[], visibility: "public" | "private", project: string, lang: string, name: string, authors?: string[], revision: string, blocks: Content_Block[], dirty: boolean }
const t = (key: string) => text(`site_overview_${key}`)
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", value = "") => { const node = document.createElement(tag); if (className) node.className = className; if (value) node.textContent = value; return node }
const button = (label: string, className: string, action: () => void, title = label) => { const node = el("button", className, label); node.type = "button"; node.title = node.ariaLabel = title; node.addEventListener("click", action); return node }
const touch = (node: Content_Block) => { node.parts = undefined; node.text = "" }
const labels = (key: string) => text(key)

export function init_overview(desk: HTMLElement): () => void {
    const abort = new AbortController(), { signal } = abort
    const windows = overview_windows()
    let manager = false
    const host = el("section", "desk_overview"); host.hidden = true; host.setAttribute("aria-label", text("desk_map")); desk.append(host)
    let loading = false, visible = false, view: HTMLElement | null = null, home: Element | null = null, doc: live | undefined, status: HTMLElement | undefined, token = 0
    let presentation: HTMLElement | null = null
    let current: HTMLElement | null = null
    let editing = false, preview = false, apply_edit: (() => boolean) | undefined
    let saved = "", identity = ""
    const identity_of = (auth: Auth_State) => JSON.stringify([auth.user?.email, auth.user?.role, auth.user?.account, !!auth.user?.step_up])
    let pending_edit = false, pending_window = false, saving = false
    const window_changed = () => {
        if (!doc || !editing || preview) return
        pending_window = JSON.stringify(windows.capture(doc.blocks)) !== JSON.stringify(doc.blocks)
        const save = edit_tools.querySelector<HTMLButtonElement>(".desk_overview_save")
        if (save) { save.disabled = !doc.dirty && !pending_edit && !pending_window; footer_badge(save, change_count(JSON.parse(saved), snapshot()) + Number(pending_edit) + Number(pending_window)) }
    }
    let paper_position: number | undefined
    let active_path = ""
    let insertion: { path: string, section: boolean, cycle: number, attrs: string } | undefined
    const focus_block = (path: string, reveal = false) => {
        const block = host.querySelector<HTMLElement>(`[data-path="${path}"] > [data-block]`)
        active_path = block ? path : ''
        const target = block ?? host.querySelector<HTMLElement>('.research_paper')
        target?.focus({ preventScroll: !reveal })
    }
    let field_history: ReturnType<typeof structured_field>["history"]
    const sync_field_history = () => { const back = edit_tools.querySelector<HTMLButtonElement>(".desk_overview_undo"), forward = edit_tools.querySelector<HTMLButtonElement>(".desk_overview_redo"); if (back) back.disabled = field_history ? !field_history.can_undo() : !undo.length; if (forward) forward.disabled = field_history ? !field_history.can_redo() : !redo.length }
    let dispose_field = () => {}
    const clear_field = () => { field_history = undefined; const dispose = dispose_field; dispose_field = () => {}; dispose(); host.querySelector(".desk_overview_figure_view")?.remove(); delete host.dataset.figureEditing; const paper = host.querySelector<HTMLElement>(":scope > .research_view"); if (paper) paper.hidden = false }
    const edit_tools = el("div", "desk_overview_tools")
    edit_tools.hidden = true
    const mount_tools = () => {
        mount_footer_editor(edit_tools)
        edit_tools.hidden = !visible
    }
    document.addEventListener('jazu:page', mount_tools, { signal })
    const edit_button = button(text("mode_edit"), "desk_overview_edit", () => { if (doc && !edit_button.disabled) { editing = true; preview = false; render(); focus_block('') } })
    edit_button.disabled = true; edit_button.hidden = true; edit_tools.append(edit_button)
    const availability = (state: "checking" | "ready" | "unavailable", eligible = true) => { edit_button.dataset.state = state; edit_button.disabled = state !== "ready"; edit_button.hidden = !eligible; edit_button.setAttribute("aria-busy", String(state === "checking")); edit_button.textContent = text("mode_edit") }
    const undo: { blocks: Content_Block[], members: Content_Member[] }[] = [], redo: { blocks: Content_Block[], members: Content_Member[] }[] = []
    const snapshot = () => ({ blocks: doc!.blocks, members: doc!.members })
    register_navigation_guard(async () => !saving && (!(doc?.dirty || pending_edit || pending_window) || window.confirm(text("site_discard"))), signal)
    const sync = init_sync(desk, host, () => current?.closest<HTMLElement>(".desk_side_page") ?? null, signal)
    const ids = () => ({ kind: desk.querySelector<HTMLElement>(".desk_site_map")?.dataset.sitePath?.startsWith("/notes/") ? "note" as const : "project" as const, project: desk.querySelector<HTMLElement>(".desk_site_map")?.dataset.sitePath?.replace(/^\/(?:projects|notes)\//, "") || project_id(desk) || "", lang: desk.querySelector<HTMLElement>(".desk_site_map")?.dataset.siteLang || document.documentElement.lang || "en" })
    const say = (message: string) => { if (status) status.textContent = message }

    const locate = (path: string) => {
        const steps = path.split(".").map(Number); let list = doc!.blocks, parent: Content_Block | undefined
        for (const step of steps.slice(0, -1)) { parent = list[step]; list = parent.children }
        return { list, index: steps.at(-1)!, node: list[steps.at(-1)!], parent, parent_path: steps.slice(0, -1).join(".") }
    }
    const change = (mutate: () => void) => { undo.push(structuredClone(snapshot())); if (undo.length > 80) undo.shift(); redo.length = 0; mutate(); doc!.dirty = JSON.stringify(snapshot()) !== saved; render() }
    const history = (back: boolean) => {
        if (field_history) { back ? field_history.undo() : field_history.redo(); sync_field_history(); return }
        if (apply_edit && !apply_edit()) return
        const from = back ? undo : redo, to = back ? redo : undo
        if (!doc || !from.length) return
        to.push(structuredClone(snapshot())); Object.assign(doc, from.pop()!); doc.authors = doc.members.map(member => member.name ? `${member.name} <${member.email}>` : member.email); doc.dirty = JSON.stringify(snapshot()) !== saved
        while (active_path) { let list = doc.blocks; const steps = active_path.split('.').map(Number); if (steps.every(index => { const block = list[index]; if (!block) return false; list = block.children; return true })) break; active_path = steps.slice(0, -1).join('.') }
        insertion = undefined; render(); focus_block(active_path)
    }
    const insert = (path: string, kind: block_kind | "subsection") => {
        if (apply_edit && !apply_edit()) return
        const where = locate(path), block = xml_blocks(templates[kind === "subsection" ? "point" : kind])[0]
        change(() => {
            if (kind === "subsection") { where.node.children.push(block); touch(where.node) }
            else if (kind === "point") {
                const owner = where.node.tag === "point" || !where.parent ? where : locate(where.parent_path)
                owner.list.splice(owner.index + 1, 0, block); owner.parent ? touch(owner.parent) : undefined
            } else if (where.node.tag === "point") { where.node.children.unshift(block); touch(where.node) }
            else { where.list.splice(where.index + 1, 0, block); if (where.parent) touch(where.parent) }
        })
    }
    const remove = (path: string) => {
        if (apply_edit && !apply_edit()) return
        const where = locate(path)
        if (where.node.tag === "point" && where.node.children.length && !window.confirm(text("site_discard"))) return
        change(() => { where.list.splice(where.index, 1); if (where.parent) touch(where.parent) })
    }
    const ensure = (tag: "header" | "abstract" | "keywords") => {
        if (apply_edit && !apply_edit()) return
        const blocks = doc!.blocks, order = ["header", "abstract", "keywords"], at = blocks.filter(block => order.indexOf(block.tag) >= 0 && order.indexOf(block.tag) < order.indexOf(tag)).length
        change(() => blocks.splice(at, 0, empty_block(tag)))
        focus_block(String(at), true)
    }
    // The cursor stays in the outline after a mutation; only a second command on an untouched starter cycles it.
    function keyboard_insert(section: boolean): void {
        // Cycling can leave an untouched equation starter without applying an invalid empty formula.
        if (apply_edit && !pending_edit && insertion?.path === active_path && locate(active_path).node.tag === 'equ' && !locate(active_path).node.text.trim()) render()
        else if (apply_edit && !apply_edit()) return
        if (doc?.kind === "note") section = false
        const where = active_path ? locate(active_path) : undefined
        const empty = (block: Content_Block, root = false): boolean => {
            if (block.text.trim() || ['node', 'edge'].includes(block.tag)) return false
            const attrs = { ...block.attrs }
            if (block.tag === 'map' && block.attrs.drawing) {
                const drawing = figure_drawing(block.attrs.drawing)
                if (drawing.decorations.length || Object.keys(drawing.positions).length || Object.keys(drawing.routes).length) return false
                delete attrs.drawing
            }
            if (!root && Object.values(attrs).some(value => value.trim())) return false
            return block.children.every(child => empty(child))
        }
        const cycling = insertion?.path === active_path && insertion.section === section && where && JSON.stringify(where.node.attrs) === insertion.attrs && empty(where.node, true)
        const parent_path = cycling ? where!.parent_path : where?.node.tag === 'point' ? active_path : where?.parent_path ?? ''
        const list = parent_path ? locate(parent_path).node.children : doc!.blocks
        const parent = parent_path ? locate(parent_path).node : undefined
        let kinds: string[], section_key = ''
        if (section) {
            const owner = parent?.attrs.name
            section_key = Object.keys(section_templates).find(key => t(`section_${key}`) === owner) ?? ''
            kinds = ['', ...(parent ? section_templates[section_key] ?? [] : Object.keys(section_templates))]
        } else kinds = doc?.kind === 'note' ? ['p', 'ol', 'table', 'fig', 'equ', 'code', 'window', 'blockquote'] : parent ? ['p', 'ol', 'table', 'fig', 'equ', 'code', 'window', 'blockquote'] : ['header', 'abstract', 'keywords'].filter(tag => !list.some(block => block.tag === tag) || cycling && where!.node.tag === tag)
        if (!kinds.length) return
        const cycle = cycling ? (insertion!.cycle + 1) % kinds.length : 0
        const block = empty_block(section ? 'point' : kinds[cycle])
        if (section && kinds[cycle]) block.attrs.name = t(`section_${kinds[cycle]}`)
        const index = cycling ? where!.index : where && where.parent_path === parent_path && where.node.tag !== 'point' ? where.index + 1 : list.length
        change(() => { list.splice(index, cycling ? 1 : 0, block); if (parent) touch(parent) })
        const path = parent_path ? `${parent_path}.${index}` : String(index)
        insertion = { path, section, cycle, attrs: JSON.stringify(block.attrs) }; focus_block(path, true)
    }
    host.addEventListener('focusin', event => {
        const row = (event.target as Element).closest<HTMLElement>('.desk_overview_row[data-path]')
        if (row) active_path = row.dataset.path!
    }, { signal })
    const overview_keydown = (event: KeyboardEvent) => {
        if (!editing || preview || event.isComposing || event.defaultPrevented) return
        const target = event.target as HTMLElement
        if (target.closest('.desk_map_view')) return
        const mod = app_modifier(event), typing = !!target.closest('input, textarea, [contenteditable="true"]')
        if (event.ctrlKey && !event.altKey && !event.metaKey && ['z', 'y'].includes(event.key.toLowerCase())) {
            if (typing) return // Chromium owns the current field's text undo stack.
            event.preventDefault(); event.stopPropagation(); history(event.key.toLowerCase() === 'z' && !event.shiftKey); focus_block(active_path)
        } else if (mod && event.key === 'Enter') {
            event.preventDefault(); event.stopPropagation(); if (!event.repeat) keyboard_insert(event.shiftKey)
        } else if (event.key === 'Delete' && !typing && active_path) {
            event.preventDefault(); event.stopPropagation(); if (event.repeat) return; const path = locate(active_path).parent_path; remove(active_path); focus_block(path)
        } else if (event.key === 'Escape') {
            event.preventDefault(); event.stopPropagation()
            if (apply_edit) { if (apply_edit()) focus_block(active_path) }
            else if (active_path) { const path = locate(active_path).parent_path; active_path = path; if (path) focus_block(path); else host.querySelector<HTMLElement>('.research_paper')?.focus() }
        }
    }
    host.addEventListener('keydown', overview_keydown, { signal })
    edit_tools.addEventListener('keydown', overview_keydown, { signal })
    function chooser(path: string, anchor: HTMLElement): void {
        anchor.parentElement?.querySelector(".desk_overview_choose")?.remove()
        const where = locate(path), menu = el("div", "desk_overview_choose"); menu.setAttribute("role", "group"); menu.setAttribute("aria-label", t("add"))
        const kinds: (block_kind | "subsection")[] = doc?.kind === "note" ? block_kinds.filter(kind => kind !== "point") : where.node.tag === "point" ? [...block_kinds, "subsection"] : where.parent ? [...block_kinds] : ["point"]
        for (const kind of kinds) menu.append(button(t(kind), "desk_overview_kind", () => { menu.remove(); insert(path, kind) }))
        menu.append(button(text("site_cancel"), "desk_overview_kind", () => menu.remove()))
        anchor.after(menu); menu.querySelector("button")?.focus()
    }
    function edit(path: string, row: HTMLElement, content: HTMLElement, source = false): void {
        if (row.querySelector(".desk_overview_form")) return
        if (apply_edit) {
            if (!apply_edit()) return
            const next = host.querySelector<HTMLElement>(`[data-path="${path}"]`), block = next?.querySelector<HTMLElement>(":scope > [data-block]")
            if (next && block) edit(path, next, block, source)
            return
        }
        const where = locate(path), form = el("form", "desk_overview_form"), error = el("p", "desk_overview_error"); error.setAttribute("role", "alert")
        const visual = visual_block(where.node) && !source
        const dirty = () => {
            pending_edit = true
            for (const control of edit_tools.querySelectorAll<HTMLButtonElement>('.desk_overview_save, .desk_overview_undo')) control.disabled = false
            const save = edit_tools.querySelector<HTMLButtonElement>('.desk_overview_save')
            if (save) footer_badge(save, change_count(JSON.parse(saved), snapshot()) + 1)
            sync_field_history()
        }
        const custom = !source && structured_block(where.node) ? structured_field(where.node, dirty, where.node.tag === "window" ? () => windows.snapshot(where.node.attrs.id)?.text : undefined) : null
        if (custom) { dispose_field = custom.dispose; field_history = custom.history; sync_field_history() }
        const field = custom?.element ?? (where.node.tag === "point" ? el("input") : visual ? inline_field(where.node, document) : el("textarea")), apply = el("button", "", t("apply")), cancel = button(text("site_cancel"), "", () => { render(); focus_block(path) })
        apply.type = "submit"
        if (field instanceof HTMLInputElement) { field.value = where.node.attrs.name ?? ""; field.maxLength = 300 }
        else if (field instanceof HTMLTextAreaElement) { field.value = block_xml(where.node); field.rows = Math.min(18, field.value.split("\n").length + 2); field.spellcheck = false }
        field.setAttribute("aria-label", t("edit"))
        const tools = el("div", "desk_overview_format"); tools.setAttribute("role", "toolbar"); tools.setAttribute("aria-label", t("edit"))
        tools.append(el("span", "desk_overview_block_kind", t(where.node.tag)))
        const restore_selection = (): Range | null => {
            const selection = window.getSelection(); if (!selection?.rangeCount) return null
            const range = selection.getRangeAt(0); if (!field.contains(range.commonAncestorContainer)) return null
            const node = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer as Element : range.commonAncestorContainer.parentElement
            const editor = node?.closest<HTMLElement>('[contenteditable="true"]')
            if (!editor || !field.contains(editor)) return null
            const saved_range = range.cloneRange(); editor.focus({ preventScroll: true }); selection.removeAllRanges(); selection.addRange(saved_range)
            return saved_range
        }
        if (visual || !source && where.node.tag === 'table') for (const [tag, label, glyph] of [["b", "map_text_bold", "B"], ["i", "map_text_italic", "I"], ["u", "map_text_underline", "U"], ["code", "site_overview_inline_code", "</>"]]) {
            const control = button(glyph, `desk_overview_format_${tag}`, () => {
                const range = restore_selection(); if (!range || tag === 'code' && range.collapsed) return
                if (tag !== 'code') document.execCommand(({ b: 'bold', i: 'italic', u: 'underline' } as Record<string, string>)[tag])
                else { const wrapper = document.createElement(tag); wrapper.append(range.cloneContents()); document.execCommand('insertHTML', false, wrapper.outerHTML) }
                field.dispatchEvent(new Event("input", { bubbles: true }))
            }, text(label))
            control.addEventListener("pointerdown", event => event.preventDefault()); tools.append(control)
        }
        if (visual && ['abstract', 'ol', 'code'].includes(where.node.tag)) {
            const paragraph = button(t('p'), 'desk_overview_paragraph', () => { if (restore_selection()) { document.execCommand('insertParagraph'); field.dispatchEvent(new Event('input', { bubbles: true })) } })
            paragraph.addEventListener('pointerdown', event => event.preventDefault()); tools.append(paragraph)
        }
        const citations = !source && (visual || where.node.tag === "table") ? citation_field(field, tools, () => {
            const blocks = structuredClone(doc!.blocks)
            let list = blocks
            const steps = path.split(".").map(Number)
            for (const step of steps.slice(0, -1)) list = list[step].children
            list[steps.at(-1)!] = custom ? custom.read() : inline_block(field, where.node)
            return blocks_source(doc!.project, doc!.name, blocks, doc!.authors, doc!.kind)
        }, catalog_sources, dirty) : undefined
        if (citations) { const dispose = dispose_field; dispose_field = () => { citations.dispose(); dispose() } }
        if (visual_block(where.node) || structured_block(where.node)) tools.append(button(source ? text("mode_edit") : "XML", "desk_overview_source", () => {
            if (!apply_edit?.()) return
            const next = host.querySelector<HTMLElement>(`[data-path="${path}"]`), block = next?.querySelector<HTMLElement>(":scope > [data-block]")
            if (next && block) edit(path, next, block, !source)
        }, source ? text("mode_edit") : t("source")))
        const attached = ["code", "table", "fig"].includes(where.node.tag) ? el("input") : undefined
        if (attached) { attached.value = where.node.attrs.window || ""; attached.ariaLabel = t("window_link"); attached.placeholder = t("window_link"); attached.addEventListener("input", dirty); form.append(attached) }
        const actions = el("div", "desk_overview_form_actions"); actions.append(apply, cancel)
        form.append(tools, field, actions, error)
        apply_edit = () => {
            try {
                citations?.apply()
                let replacement: Content_Block
                if (custom) replacement = custom.read()
                else if (field instanceof HTMLInputElement) { replacement = { ...where.node, attrs: { ...where.node.attrs, name: field.value.trim() } } }
                else if (field instanceof HTMLTextAreaElement) { const parsed = xml_blocks(field.value); if (parsed.length !== 1 || (parsed[0].tag !== where.node.tag && !(where.parent === undefined ? false : block_kinds.includes(parsed[0].tag as block_kind)))) throw new Error(t("one_block")); replacement = parsed[0] }
                else replacement = inline_block(field, where.node)
                if (attached) { replacement.attrs = { ...replacement.attrs }; if (attached.value.trim()) replacement.attrs.window = attached.value.trim(); else delete replacement.attrs.window }
                if (replacement.tag === "fig") figure_drawing(replacement.children.find(node => node.tag === "map")?.attrs.drawing)
                if (block_xml(replacement) === block_xml(where.node)) render()
                else change(() => { where.list[where.index] = replacement })
                return true
            } catch (problem) { error.textContent = problem instanceof Error ? problem.message : String(problem); return false }
        }
        form.addEventListener("submit", event => { event.preventDefault(); if (apply_edit?.()) focus_block(path) })
        field.addEventListener("input", dirty)
        field.addEventListener("keydown", event => {
            if (event.isComposing) return
            if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); if (apply_edit?.()) focus_block(path) }
        })
        if (visual || !source && where.node.tag === "table") field.addEventListener("paste", event => {
            event.preventDefault(); const selection = window.getSelection(); if (!selection?.rangeCount) return
            const range = selection.getRangeAt(0); if (!field.contains(range.commonAncestorContainer)) return
            document.execCommand('insertText', false, (event as ClipboardEvent).clipboardData?.getData('text/plain') ?? '')
        })
        if (where.node.tag === "fig" && !source) {
            const origin = content.getBoundingClientRect(), pane = el("section", "desk_overview_figure_view"), navigation = el("nav", "desk_overview_figure_nav")
            navigation.setAttribute("aria-label", t("fig"))
            navigation.append(button(`← ${t("paper")}`, "desk_overview_figure_back", () => { if (apply_edit?.()) host.querySelector<HTMLElement>(`[data-path="${path}"] > [data-block]`)?.focus({ preventScroll: true }) }))
            const properties = el("details", "desk_overview_figure_properties"), summary = el("summary", "", where.node.attrs.name || t("fig"))
            properties.append(summary, custom!.metadata)
            navigation.append(properties, tools)
            form.append(actions)
            form.classList.add("desk_overview_figure_form")
            form.prepend(navigation)
            pane.append(form); paper_position = host.scrollTop; host.dataset.figureEditing = "true"
            host.querySelector<HTMLElement>(":scope > .research_view")!.hidden = true; host.append(pane); host.scrollTop = 0
            if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
                const bounds = pane.getBoundingClientRect()
                pane.animate([{ transform: `translate(${origin.x - bounds.x}px, ${origin.y - bounds.y}px) scale(${Math.min(1, origin.width / Math.max(1, bounds.width))})`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "ease-out" })
            }
            navigation.querySelector("button")!.focus({ preventScroll: true })
        } else { row.classList.add("is_editing"); content.hidden = true; row.append(form) }
        active_path = path
        const focusable = where.node.tag === 'fig' && !source ? field.querySelector<HTMLElement>('.desk_map_surface') : field.matches('input, textarea, [contenteditable="true"]') ? field : field.querySelector<HTMLElement>('input, textarea, [contenteditable="true"]')
        focusable?.focus()
        if (visual) {
            const item = field.querySelector(':scope > li, :scope > p')
            if (item) { const range = document.createRange(); range.selectNodeContents(item); range.collapse(true); const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range) }
        }
    }
    function decorate(paper: HTMLElement): void {
        // Catalog definitions live at the research root; their editable row is in List of Contents.
        for (const [index, block] of doc!.blocks.entries()) if (["ref", "note"].includes(block.tag)) {
            const item = [...paper.querySelectorAll<HTMLElement>('[data-catalog-id]')].find(item => item.dataset.catalogId === block.attrs.id)
            if (item) item.dataset.block = String(index)
        }
        for (const content of [...paper.querySelectorAll<HTMLElement>("[data-block]")]) {
            const path = content.dataset.block!, row = el("div", "desk_overview_row")
            row.dataset.path = path; row.dataset.tag = locate(path).node.tag
            content.removeAttribute('aria-hidden')
            const add = button("+", "desk_overview_add", () => chooser(path, add), t("add"))
            add.tabIndex = -1 // Ghost toolbars and contextual insertion expose the same keyboard operations.
            content.replaceWith(row)
            const remove_button = button("", "desk_overview_delete", () => remove(path), t("delete"))
            remove_button.tabIndex = -1; remove_button.setAttribute('aria-keyshortcuts', 'Delete')
            const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg"), shape = document.createElementNS(icon.namespaceURI, "path")
            icon.setAttribute("viewBox", "0 0 24 24"); icon.setAttribute("aria-hidden", "true"); shape.setAttribute("d", "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"); icon.append(shape); remove_button.append(icon)
            row.append(remove_button, content)
            if (where_allows_insert(path)) row.append(add)
            content.addEventListener("click", event => {
                const target = event.target as Element, marker = target.closest<HTMLElement>(".research_paper_note, .research_paper_cite")
                if (marker) {
                    event.preventDefault()
                    const note_id = marker.classList.contains("research_paper_note") ? marker.id.replace(/^research-(?:live|view)-/, "") : ""
                    const reference = marker.dataset.citeRef
                    edit(path, row, content)
                    for (const token of host.querySelectorAll<HTMLElement>(`[data-path="${path}"] [data-inline-token]`)) {
                        const node = JSON.parse(token.dataset.inlineToken!) as Content_Block
                        if (note_id ? node.tag === "note" && node.attrs.id === note_id : node.tag === "cite" && node.attrs.ref === reference) { token.click(); break }
                    }
                } else if (!target.closest("a, .desk_wbox")) edit(path, row, content)
            })
            content.tabIndex = 0; content.setAttribute("aria-label", `${t("edit")}: ${content.textContent?.slice(0, 60) ?? ""}`)
            content.addEventListener('focus', () => { active_path = path })
            content.addEventListener("keydown", event => { if (event.key === "Enter" && !app_modifier(event) && event.target === content) { event.preventDefault(); edit(path, row, content) } })
            const node = locate(path).node
            if (node.tag === 'point') {
                const key = [...Object.keys(section_templates), ...Object.values(section_templates).flat()].find(key => t(`section_${key}`) === node.attrs.name)
                if (key) row.after(el('small', 'desk_overview_hint', t(`hint_${key}`)))
                const ghosts = el('div', 'desk_overview_ghosts'); ghosts.setAttribute('role', 'toolbar'); ghosts.ariaLabel = t('add')
                for (const kind of ['p', 'blockquote', 'ol', 'table', 'fig', 'equ', 'code', 'window', 'subsection'] as const) ghosts.append(button(`+ ${t(kind)}`, 'desk_overview_ghost', () => { if (apply_edit && !apply_edit()) return; active_path = path; const parent = locate(path).node; if (kind === 'subsection') { insertion = undefined; keyboard_insert(true) } else { change(() => { parent.children.push(empty_block(kind)); touch(parent) }); focus_block(`${path}.${parent.children.length - 1}`, true) } }))
                row.parentElement!.append(ghosts)
            }
        }
        const ghosts = el('div', 'desk_overview_ghosts'); ghosts.setAttribute('role', 'toolbar'); ghosts.ariaLabel = t('add')
        if (doc!.kind === "note") {
            for (const kind of block_kinds.filter(kind => kind !== "point")) ghosts.append(button(`+ ${t(kind)}`, "desk_overview_ghost", () => { change(() => doc!.blocks.push(empty_block(kind))); focus_block(String(doc!.blocks.length - 1), true) }))
        } else {
            for (const tag of ['header', 'abstract', 'keywords'] as const) if (!doc!.blocks.some(block => block.tag === tag)) ghosts.append(button(`+ ${t(tag)}`, 'desk_overview_ghost', () => ensure(tag)))
            ghosts.append(button(`+ ${t('point')}`, 'desk_overview_ghost', () => { active_path = ''; keyboard_insert(true) }))
            ghosts.append(button(`+ ${t('window')}`, 'desk_overview_ghost', () => { change(() => doc!.blocks.push(empty_block("window"))); focus_block(String(doc!.blocks.length - 1), true) }))
        }
        paper.append(ghosts)
        paper.querySelector('[data-catalog-kind="ref"]')?.append(button(`+ ${t("reference")}`, "desk_overview_reference_add", () => {
            if (apply_edit && !apply_edit()) return
            const index = doc!.blocks.length
            change(() => doc!.blocks.push({ tag: "ref", attrs: { id: `ref-${crypto.randomUUID()}` }, text: "", children: [] }))
            const row = host.querySelector<HTMLElement>(`[data-path="${index}"]`), content = row?.querySelector<HTMLElement>(":scope > [data-block]")
            if (row && content) edit(String(index), row, content)
        }))
    }
    function where_allows_insert(path: string): boolean {
        const where = locate(path)
        return !["header", "abstract"].includes(where.node.tag) && where.parent?.tag !== "abstract"
    }
    function catalog_sources() {
        const entries = JSON.parse(view?.dataset.researchCatalog || "[]") as { id: string, name: string, kind: "project" | "note", url: string, blocks: Content_Block[] }[]
        return entries.map(entry => ({ ...blocks_source(entry.kind === "note" ? entry.id.replace(/^notes\//, "") : entry.id, entry.name, entry.blocks, undefined, entry.kind), private: false, url: site_url(entry.url, "href") }))
    }
    const env = (): paper_env => ({ lookup: id => catalog_sources().find(source => source.id === id), label: labels, lang: document.documentElement.lang || "en", live: true, editing: editing && !preview })
    function render(): void {
        if (!doc) return
        presentation?.querySelector(".note_media")?.dispatchEvent(new Event("jazu:note-pause"))
        const keep = paper_position ?? host.scrollTop; paper_position = undefined
        clear_field()
        apply_edit = undefined
        pending_edit = false
        host.dataset.preview = String(preview)
        host.dataset.editing = edit_tools.dataset.editing = 'true'
        const bar = el("div", "desk_overview_bar")
        bar.setAttribute('role', 'toolbar'); bar.ariaLabel = t('edit')
        status = el("p", "desk_overview_status"); status.setAttribute("role", "status")
        const save = button(text("site_save"), "desk_overview_save", () => void persist()), discard = button(text("site_cancel"), "desk_overview_discard", cancel_edit)
        save.disabled = !doc.dirty
        footer_badge(save, change_count(JSON.parse(saved), snapshot()))
        const back = button("↶", "desk_overview_undo", () => history(true), text("note_undo")), forward = button("↷", "desk_overview_redo", () => history(false), text("note_redo"))
        back.disabled = !undo.length; forward.disabled = !redo.length
        const toggle = button(t("preview"), "desk_overview_preview", () => { if (apply_edit && !apply_edit()) return; preview = !preview; render() })
        toggle.setAttribute("aria-pressed", String(preview))
        bar.append(footer_group(back, forward), footer_group(discard, toggle, save), status)
        const paper = to_dom(render_paper(blocks_source(doc.project, doc.name, doc.blocks, doc.authors, doc.kind), env(), "research-live")) as HTMLElement
        paper.tabIndex = -1
        if (!preview) decorate(paper)
        host.replaceChildren(el("div", "research_view research_view_live"))
        edit_tools.replaceChildren(bar); mount_tools()
        host.querySelector(".research_view")!.append(paper); host.scrollTop = keep
        if (!preview) {
            const mine = token
            void get_auth().then(async auth => {
                if (auth.user?.role !== "owner" || auth.user.step_up || mine !== token || !paper.isConnected) return
                const control = doc!.kind === "project" ? await project_visibility_control({ id: doc!.project, lang: doc!.lang, command, text, ready: () => !saving && !doc?.dirty && !pending_edit, saved: load }) : button(text(`site_project_${doc!.visibility}`), "desk_overview_visibility", () => {
                    if (!doc || doc.dirty || pending_edit || saving) { say(text("site_project_save_outline")); return }
                    void command({ action: "members", target: "research", kind: "note", project: doc.project, lang: doc.lang, path: "/", revision: doc.revision, visibility: doc.visibility === "public" ? "private" : "public" }).then(load).catch(error => say(String(error.message || error)))
                })
                if (mine === token && paper.isConnected) paper.querySelector(".research_paper_head")?.append(control)
            }).catch(error => { if (mine === token && paper.isConnected) say(error instanceof Error ? error.message : text("site_operation_failed")) })
        }
        mount_authors(paper, !preview && manager)
        windows.mount(paper, doc?.resource_paths, window_changed); window_changed()
        sync.refresh(); sync.reapply()
    }
    function mount_authors(paper: HTMLElement, edit = false): void {
        const view = view_data(), members = doc?.members || view.members
        if (!members?.length) return
        const header = paper.querySelector(".research_paper_head")
        if (!header) return
        header.querySelector(".research_paper_authors")?.setAttribute("hidden", "")
        header.querySelector(".desk_overview_authors")?.remove()
        header.append(author_chips(members, edit, next => { if (doc && manager && (!apply_edit || apply_edit())) change(() => { doc!.members = next; doc!.authors = next.map(member => member.name ? `${member.name} <${member.email}>` : member.email) }) }))
        if (!editing) {
            header.querySelector(".desk_overview_visibility")?.remove()
            const badge = button(text(`site_project_${doc?.visibility || "public"}`), "desk_overview_visibility", () => {}); badge.disabled = true; header.append(badge)
        }
    }
    function view_data(): { members?: Content_Member[], kind?: string } {
        const element = host.querySelector<HTMLElement>(".research_view[data-research-members]") || view
        return { members: element?.dataset.researchMembers ? JSON.parse(element.dataset.researchMembers) : undefined, kind: element?.dataset.researchKind }
    }
    async function load(): Promise<void> {
        const { project, lang, kind } = ids(), mine = ++token
        if (!project) return
        loading = true
        try {
            const auth = await get_auth()
            if (mine !== token || !visible) return
            identity = identity_of(auth)
            manager = auth.user?.role === "owner" && !auth.user.step_up
            if (!auth.user || auth.user.step_up) { availability("unavailable", false); return }
            availability("checking")
            const result = await command({ action: "read", target: "research", project, lang, kind, path: "/" }) as Editor_Research
            if (mine !== token || !visible) return
            if (!result.blocks || !result.revision) { doc = undefined; editing = false; availability("unavailable"); mount_static(); return }
            view_source(host, (result as Editor_Research & { source_node?: string }).source_node)
            document.dispatchEvent(new CustomEvent('jazu:editor-rights', { detail: true }))
            doc = { project, lang, kind, resource_paths: result.resource_paths, editable: result.editable, members: result.members || [], visibility: result.visibility || "public", name: result.name ?? project, authors: result.authors, revision: result.revision, blocks: result.blocks, dirty: false }; saved = JSON.stringify(snapshot()); undo.length = redo.length = 0; availability(result.editable ? "ready" : "unavailable", result.editable); editing ? render() : mount_static()
        } catch { if (mine === token) { doc = undefined; editing = false; availability("unavailable"); mount_static() } }
        finally { if (mine === token) loading = false }
    }
    async function persist(): Promise<void> {
        if (saving) return
        host.querySelector(".desk_overview_authors")?.dispatchEvent(new Event("jazu:authors-apply"))
        if (host.querySelector(".desk_overview_authors input")) return
        if (apply_edit && !apply_edit()) return
        if (doc) {
            const captured = windows.capture(doc.blocks)
            if (JSON.stringify(captured) !== JSON.stringify(doc.blocks)) change(() => { doc!.blocks = captured })
            pending_window = false
        }
        if (!doc?.dirty) return
        const draft = doc; saving = true; host.inert = edit_tools.inert = true; say(text("site_saving"))
        try {
            await command({ action: "edit", target: "research", kind: draft.kind, project: draft.project, lang: draft.lang, path: "/", revision: draft.revision, blocks: draft.blocks })
            const before = JSON.parse(saved) as { members: Content_Member[] }
            if (manager && JSON.stringify(before.members) !== JSON.stringify(draft.members)) {
                const latest = await command({ action: "read", target: "research", kind: draft.kind, project: draft.project, lang: draft.lang, path: "/" }) as Editor_Research
                await command({ action: "members", target: "research", kind: draft.kind, project: draft.project, lang: draft.lang, path: "/", revision: latest.revision, members: draft.members })
            }
            editing = false; preview = false; await load()
        } catch (problem) { say(problem instanceof Error ? problem.message : text("site_operation_failed")) }
        finally { saving = false; host.inert = edit_tools.inert = false }
    }
    function cancel_edit(): void {
        editing = false; preview = false; clear_field(); apply_edit = undefined; pending_edit = false; pending_window = false
        if (doc) { Object.assign(doc, JSON.parse(saved)); if (doc.members.length) doc.authors = doc.members.map(member => member.name ? `${member.name} <${member.email}>` : member.email); doc.dirty = false }
        undo.length = redo.length = 0; mount_static()
    }
    document.addEventListener('jazu:discard-edits', cancel_edit, { signal })
    function mount_static(): void {
        const keep = host.scrollTop
        host.dataset.editing = edit_tools.dataset.editing = 'false'
        edit_tools.replaceChildren(edit_button); mount_tools()
        if (doc) {
            const paper = el("div", "research_view")
            paper.append(to_dom(render_paper(blocks_source(doc.project, doc.name, doc.blocks, doc.authors, doc.kind), env(), "research-view")))
            host.replaceChildren(paper)
        } else if (view) host.replaceChildren(view)
        if (presentation) { host.querySelector(".research_view")?.removeAttribute("data-note-video"); host.querySelector(".research_view")?.append(presentation); presentation.querySelector("[data-note-video-toggle]")?.setAttribute("aria-pressed", "false"); const media = presentation.querySelector<HTMLElement>(".note_media"); if (media) media.hidden = true }
        host.scrollTop = keep
        const paper = host.querySelector<HTMLElement>(".research_paper")
        if (paper) { mount_authors(paper); windows.mount(paper, doc?.resource_paths, window_changed) }
        sync.refresh(); sync.reapply()
    }
    function show(map: HTMLElement | null): void {
        if (map !== current) {
            presentation?.querySelector(".note_media")?.dispatchEvent(new Event("jazu:note-pause")); presentation = null
            view_source(host)
            windows.dispose()
            clear_field()
            paper_position = undefined
            token++; loading = false; doc = undefined
            editing = false; preview = false; availability("checking", false); undo.length = redo.length = 0; apply_edit = undefined
            active_path = ''; insertion = undefined
            if (view && home && host.contains(view)) home.append(view)
            view = null; home = null
        }
        visible = true; host.hidden = false; current = map
        mount_tools()
        const found = map?.querySelector<HTMLElement>(".research_view") ?? desk.querySelector<HTMLElement>(".desk_site_map .research_view") ?? null
        if (found && found !== view) { view = found; home = found.parentElement; presentation = found.querySelector<HTMLElement>("[data-note-presentation]") }
        if (!editing) mount_static()
        if (!doc && !loading) void load()
    }
    function hide(): void {
        presentation?.querySelector(".note_media")?.dispatchEvent(new Event("jazu:note-pause"))
        visible = false; host.hidden = true; token++; loading = false
        edit_tools.hidden = true
        if (view && home && host.contains(view)) home.append(view)
    }
    desk.addEventListener("jazu:overview", event => { const detail = (event as CustomEvent<{ visible: boolean, map: HTMLElement | null }>).detail; detail.visible ? show(detail.map) : hide() }, { signal })

    document.addEventListener("jazu:auth", () => { void get_auth().then(auth => { if (signal.aborted || identity_of(auth) === identity) return; identity = identity_of(auth); token++; loading = false; doc = undefined; editing = false; view_source(host); clear_field(); apply_edit = undefined; pending_edit = false; if (visible) { mount_static(); void load() } }).catch(() => {}) }, { signal })

    let printing: HTMLElement | undefined
    window.addEventListener("beforeprint", () => {
        if (!visible || document.documentElement.dataset.printDefault !== "overview") return
        printing?.remove(); printing = undefined
        document.documentElement.dataset.printMenu = "overview"
        const published = host.querySelector<HTMLElement>(".research_view[data-research-blocks]") || view
        const source = doc ? blocks_source(doc.project, doc.name, doc.blocks, doc.authors, doc.kind) : published?.dataset.researchBlocks ? blocks_source(published.dataset.researchProject || ids().project, published.dataset.researchName || "", JSON.parse(published.dataset.researchBlocks), view_data().members?.map(member => member.name ? `${member.name} <${member.email}>` : member.email), published.dataset.researchKind === "note" ? "note" : "project") : undefined
        if (!source) return
        const container = el("div", "research_print research_print_live"), main = document.querySelector("main")
        container.append(to_dom(render_paper(source, { lookup: env().lookup, label: labels, lang: document.documentElement.lang || "en", live: true, print: true, snapshot: windows.snapshot }, "research-print")))
        for (const mark of container.querySelectorAll("[data-block]")) mark.removeAttribute("data-block")
        main?.append(container); printing = container
    }, { signal })
    window.addEventListener("afterprint", () => { delete document.documentElement.dataset.printMenu; printing?.remove(); printing = undefined }, { signal })
    window.addEventListener("beforeunload", event => { if (doc?.dirty || pending_edit || pending_window) { event.preventDefault(); event.returnValue = "" } }, { signal })
    return () => { hide(); windows.dispose(); clear_field(); abort.abort(); edit_tools.remove(); host.remove() }
}
