/** The Overview map as a research document: everyone reads the published paper; the owner and listed collaborators
 * (when the Editor node is active) get live block editing. Printing the open Overview uses the paper layout.
 */
import { text } from "../index.ts"
import { get_auth, type Auth_State } from "../work/sign.ts"
import { command } from "./sites.ts"
import { init_sync } from "./overview_sync.ts"
import { to_dom } from "../../shared/vnode/vnode.tsx"
import { render_paper, type paper_env } from "../../shared/research/render.tsx"
import { block_kinds, block_xml, blocks_source, templates, xml_blocks, type block_kind } from "../../shared/research/blocks.ts"
import type { Content_Block, Editor_Research } from "../../shared/content/editor.ts"
import { inline_field, inline_block, visual_block } from "./overview_inline.ts"
import { register_navigation_guard } from "../site/navigation.ts"
import { structured_field, structured_block } from "./overview_fields.ts"
import { figure_drawing } from "../../shared/research/drawing.ts"

type live = { project: string, lang: string, name: string, authors?: string[], revision: string, blocks: Content_Block[], dirty: boolean }
const t = (key: string) => text(`site_overview_${key}`)
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", value = "") => { const node = document.createElement(tag); if (className) node.className = className; if (value) node.textContent = value; return node }
const button = (label: string, className: string, action: () => void, title = label) => { const node = el("button", className, label); node.type = "button"; node.title = node.ariaLabel = title; node.addEventListener("click", action); return node }
const touch = (node: Content_Block) => { node.parts = undefined; node.text = "" }
const labels = (key: string) => text(key)

export function init_overview(desk: HTMLElement): () => void {
    const abort = new AbortController(), { signal } = abort
    const host = el("section", "desk_overview"); host.hidden = true; host.setAttribute("aria-label", text("desk_map")); desk.append(host)
    let loading = false, visible = false, view: HTMLElement | null = null, home: Element | null = null, doc: live | undefined, status: HTMLElement | undefined, token = 0
    let current: HTMLElement | null = null
    let editing = false, preview = false, apply_edit: (() => boolean) | undefined
    let saved = "", identity = ""
    const identity_of = (auth: Auth_State) => JSON.stringify([auth.user?.email, auth.user?.role, auth.user?.account, !!auth.user?.step_up])
    let pending_edit = false, saving = false
    let paper_position: number | undefined
    let dispose_field = () => {}
    const clear_field = () => { const dispose = dispose_field; dispose_field = () => {}; dispose(); host.querySelector(".desk_overview_figure_view")?.remove(); delete host.dataset.figureEditing; const paper = host.querySelector<HTMLElement>(":scope > .research_view"); if (paper) paper.hidden = false }
    const edit_tools = el("div", "desk_site_tools desk_overview_tools")
    const edit_button = button(text("mode_edit"), "desk_overview_edit", () => { if (doc && !edit_button.disabled) { editing = true; preview = false; render() } })
    edit_button.disabled = true; edit_button.hidden = true; edit_tools.append(edit_button)
    const availability = (state: "checking" | "ready" | "unavailable", eligible = true) => { edit_button.dataset.state = state; edit_button.disabled = state !== "ready"; edit_button.hidden = !eligible; edit_button.setAttribute("aria-busy", String(state === "checking")); edit_button.textContent = text("mode_edit") }
    const undo: Content_Block[][] = [], redo: Content_Block[][] = []
    const toolbar_size = new ResizeObserver(entries => { const bar = entries[0]?.target; if (bar) host.style.setProperty("--rv-offset", `${bar.getBoundingClientRect().height}px`) })
    register_navigation_guard(async () => !saving && (!(doc?.dirty || pending_edit) || window.confirm(text("site_discard"))), signal)
    const sync = init_sync(desk, host, () => current?.closest<HTMLElement>(".desk_side_page") ?? null, signal)
    const ids = () => { const match = location.pathname.match(/^\/projects\/([^/]+)/); return { project: match?.[1] ?? "", lang: document.documentElement.lang || "en" } }
    const say = (message: string) => { if (status) status.textContent = message }

    const locate = (path: string) => {
        const steps = path.split(".").map(Number); let list = doc!.blocks, parent: Content_Block | undefined
        for (const step of steps.slice(0, -1)) { parent = list[step]; list = parent.children }
        return { list, index: steps.at(-1)!, node: list[steps.at(-1)!], parent, parent_path: steps.slice(0, -1).join(".") }
    }
    const change = (mutate: () => void) => { undo.push(structuredClone(doc!.blocks)); if (undo.length > 80) undo.shift(); redo.length = 0; mutate(); doc!.dirty = JSON.stringify(doc!.blocks) !== saved; render() }
    const history = (back: boolean) => {
        if (apply_edit && !apply_edit()) return
        const from = back ? undo : redo, to = back ? redo : undo
        if (!doc || !from.length) return
        to.push(structuredClone(doc.blocks)); doc.blocks = from.pop()!; doc.dirty = JSON.stringify(doc.blocks) !== saved; render()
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
        change(() => blocks.splice(at, 0, xml_blocks(tag === "abstract" ? "<abstract><p>Text</p></abstract>" : `<${tag}>Text</${tag}>`)[0]))
    }
    function chooser(path: string, anchor: HTMLElement): void {
        anchor.parentElement?.querySelector(".desk_overview_choose")?.remove()
        const where = locate(path), menu = el("div", "desk_overview_choose"); menu.setAttribute("role", "group"); menu.setAttribute("aria-label", t("add"))
        const kinds: (block_kind | "subsection")[] = where.node.tag === "point" ? [...block_kinds, "subsection"] : where.parent ? [...block_kinds] : ["point"]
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
        const dirty = () => { pending_edit = true; say(text("unsaved")); for (const control of host.querySelectorAll<HTMLButtonElement>(".desk_overview_save, .desk_overview_discard, .desk_overview_undo")) control.disabled = false }
        const custom = !source && structured_block(where.node) ? structured_field(where.node, dirty) : null
        if (custom) dispose_field = custom.dispose
        const field = custom?.element ?? (where.node.tag === "point" ? el("input") : visual ? inline_field(where.node, document) : el("textarea")), apply = el("button", "", t("apply")), cancel = button(text("site_cancel"), "", () => render())
        apply.type = "submit"
        if (field instanceof HTMLInputElement) { field.value = where.node.attrs.name ?? ""; field.required = true; field.maxLength = 300 }
        else if (field instanceof HTMLTextAreaElement) { field.value = block_xml(where.node); field.rows = Math.min(18, field.value.split("\n").length + 2); field.spellcheck = false }
        field.setAttribute("aria-label", t("edit"))
        const tools = el("div", "desk_overview_format"); tools.setAttribute("role", "toolbar"); tools.setAttribute("aria-label", t("edit"))
        tools.append(el("span", "desk_overview_block_kind", t(where.node.tag)))
        if (visual) for (const [tag, label, glyph] of [["b", "map_text_bold", "B"], ["i", "map_text_italic", "I"], ["u", "map_text_underline", "U"], ["code", "site_overview_inline_code", "</>"]]) {
            const control = button(glyph, `desk_overview_format_${tag}`, () => {
                const selection = window.getSelection(); if (!selection?.rangeCount) return
                const range = selection.getRangeAt(0); if (range.collapsed || !field.contains(range.commonAncestorContainer)) return
                const wrapper = document.createElement(tag); wrapper.append(range.extractContents()); range.insertNode(wrapper); range.selectNodeContents(wrapper); selection.removeAllRanges(); selection.addRange(range)
                field.dispatchEvent(new Event("input", { bubbles: true }))
            }, text(label))
            control.addEventListener("pointerdown", event => event.preventDefault()); tools.append(control)
        }
        if (visual_block(where.node) || structured_block(where.node)) tools.append(button(source ? text("mode_edit") : "XML", "desk_overview_source", () => {
            if (!apply_edit?.()) return
            const next = host.querySelector<HTMLElement>(`[data-path="${path}"]`), block = next?.querySelector<HTMLElement>(":scope > [data-block]")
            if (next && block) edit(path, next, block, !source)
        }, source ? text("mode_edit") : t("source")))
        const actions = el("div", "desk_overview_form_actions"); actions.append(apply, cancel)
        form.append(tools, field, actions, error)
        apply_edit = () => {
            try {
                let replacement: Content_Block
                if (custom) replacement = custom.read()
                else if (field instanceof HTMLInputElement) { const name = field.value.trim(); if (!name) throw new Error(t("name_required")); replacement = { ...where.node, attrs: { ...where.node.attrs, name } } }
                else if (field instanceof HTMLTextAreaElement) { const parsed = xml_blocks(field.value); if (parsed.length !== 1 || (parsed[0].tag !== where.node.tag && !(where.parent === undefined ? false : block_kinds.includes(parsed[0].tag as block_kind)))) throw new Error(t("one_block")); replacement = parsed[0] }
                else replacement = inline_block(field, where.node)
                if (replacement.tag === "fig") figure_drawing(replacement.children.find(node => node.tag === "map")?.attrs.drawing)
                if (block_xml(replacement) === block_xml(where.node)) render()
                else change(() => { where.list[where.index] = replacement })
                return true
            } catch (problem) { error.textContent = problem instanceof Error ? problem.message : String(problem); return false }
        }
        form.addEventListener("submit", event => { event.preventDefault(); apply_edit?.() })
        field.addEventListener("input", dirty)
        field.addEventListener("keydown", event => {
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); render() }
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); apply_edit?.() }
        })
        if (visual) field.addEventListener("paste", event => {
            event.preventDefault(); const selection = window.getSelection(); if (!selection?.rangeCount) return
            const range = selection.getRangeAt(0); if (!field.contains(range.commonAncestorContainer)) return
            range.deleteContents(); const node = document.createTextNode((event as ClipboardEvent).clipboardData?.getData("text/plain") ?? ""); range.insertNode(node); range.setStartAfter(node); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); field.dispatchEvent(new Event("input", { bubbles: true }))
        })
        if (where.node.tag === "fig" && !source) {
            const origin = content.getBoundingClientRect(), pane = el("section", "desk_overview_figure_view"), navigation = el("nav", "desk_overview_figure_nav")
            navigation.setAttribute("aria-label", t("fig"))
            navigation.append(button(`← ${t("paper")}`, "desk_overview_figure_back", () => { if (apply_edit?.()) host.querySelector<HTMLElement>(`[data-path="${path}"] > [data-block]`)?.focus({ preventScroll: true }) }))
            const properties = el("details", "desk_overview_figure_properties"), summary = el("summary", "", where.node.attrs.name || t("fig"))
            properties.append(summary, custom!.metadata)
            navigation.append(properties, tools, actions)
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
        field.focus()
    }
    function decorate(paper: HTMLElement): void {
        for (const content of [...paper.querySelectorAll<HTMLElement>("[data-block]")]) {
            const path = content.dataset.block!, row = el("div", "desk_overview_row")
            row.dataset.path = path; row.dataset.tag = locate(path).node.tag
            const add = button("+", "desk_overview_add", () => chooser(path, add), t("add"))
            content.replaceWith(row)
            const remove_button = button("", "desk_overview_delete", () => remove(path), t("delete"))
            const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg"), shape = document.createElementNS(icon.namespaceURI, "path")
            icon.setAttribute("viewBox", "0 0 24 24"); icon.setAttribute("aria-hidden", "true"); shape.setAttribute("d", "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"); icon.append(shape); remove_button.append(icon)
            row.append(remove_button, content)
            if (where_allows_insert(path)) row.append(add)
            content.addEventListener("click", event => { if (!(event.target as Element).closest("a")) edit(path, row, content) })
            content.tabIndex = 0; content.setAttribute("aria-label", `${t("edit")}: ${content.textContent?.slice(0, 60) ?? ""}`)
            content.addEventListener("keydown", event => { if (event.key === "Enter" && event.target === content) { event.preventDefault(); edit(path, row, content) } })
        }
    }
    function where_allows_insert(path: string): boolean {
        const where = locate(path)
        return !["header", "abstract"].includes(where.node.tag) && where.parent?.tag !== "abstract"
    }
    const env = (): paper_env => ({ lookup: () => undefined, label: labels, lang: document.documentElement.lang || "en", live: true })
    function render(): void {
        if (!doc) return
        const keep = paper_position ?? host.scrollTop; paper_position = undefined
        clear_field()
        apply_edit = undefined
        pending_edit = false
        host.dataset.preview = String(preview)
        const bar = el("div", "desk_overview_bar")
        status = el("p", "desk_overview_status"); status.setAttribute("role", "status")
        const save = button(text("site_save"), "desk_overview_save", () => void persist()), discard = button(text("site_cancel"), "desk_overview_discard", () => { if (doc!.dirty || pending_edit) { if (!window.confirm(text("site_discard"))) return }; editing = false; clear_field(); apply_edit = undefined; pending_edit = false; doc!.blocks = JSON.parse(saved); doc!.dirty = false; undo.length = redo.length = 0; mount_static() })
        save.disabled = !doc.dirty
        const back = button("↶", "desk_overview_undo", () => history(true), text("note_undo")), forward = button("↷", "desk_overview_redo", () => history(false), text("note_redo"))
        back.disabled = !undo.length; forward.disabled = !redo.length
        const toggle = button(preview ? text("mode_edit") : t("preview"), "desk_overview_preview", () => { if (apply_edit && !apply_edit()) return; preview = !preview; render() })
        toggle.setAttribute("aria-pressed", String(preview))
        bar.append(el("span", "desk_overview_mode", preview ? t("preview") : t("editing")), back, forward, toggle)
        for (const tag of ["header", "abstract", "keywords"] as const) if (!doc.blocks.some(block => block.tag === tag)) bar.append(button(`+ ${t(tag)}`, "desk_overview_tool", () => ensure(tag)))
        if (!doc.blocks.some(block => block.tag === "point")) bar.append(button(`+ ${t("point")}`, "desk_overview_tool", () => change(() => { doc!.blocks.push(xml_blocks(templates.point)[0]) })))
        bar.append(status, discard, save); status.textContent = doc.dirty ? text("unsaved") : t("saved")
        const paper = to_dom(render_paper(blocks_source(doc.project, doc.name, doc.blocks, doc.authors), env(), "research-live")) as HTMLElement
        if (!preview) decorate(paper)
        host.replaceChildren(bar, el("div", "research_view research_view_live"))
        toolbar_size.disconnect(); toolbar_size.observe(bar)
        host.querySelector(".research_view")!.append(paper); host.scrollTop = keep
        sync.refresh(); sync.reapply()
    }
    async function load(): Promise<void> {
        const { project, lang } = ids(), mine = ++token
        if (!project) return
        loading = true
        try {
            const auth = await get_auth()
            if (mine !== token || !visible) return
            identity = identity_of(auth)
            if (!auth.user || auth.user.step_up) { availability("unavailable", false); return }
            availability("checking")
            const result = await command({ action: "read", target: "research", project, lang, path: "/" }) as Editor_Research
            if (mine !== token || !visible) return
            if (!result.editable || !result.blocks || !result.revision) { doc = undefined; editing = false; availability("unavailable"); mount_static(); return }
            doc = { project, lang, name: result.name ?? project, authors: result.authors, revision: result.revision, blocks: result.blocks, dirty: false }; saved = JSON.stringify(doc.blocks); undo.length = redo.length = 0; availability("ready"); editing ? render() : mount_static()
        } catch { if (mine === token) { doc = undefined; editing = false; availability("unavailable"); mount_static() } }
        finally { if (mine === token) loading = false }
    }
    async function persist(): Promise<void> {
        if (saving) return
        if (apply_edit && !apply_edit()) return
        if (!doc?.dirty) return
        const draft = doc; saving = true; host.inert = true; say(text("site_saving"))
        try {
            await command({ action: "edit", target: "research", project: draft.project, lang: draft.lang, path: "/", revision: draft.revision, blocks: draft.blocks })
            await load(); say(text("site_saved"))
        } catch (problem) { say(problem instanceof Error ? problem.message : text("site_operation_failed")) }
        finally { saving = false; host.inert = false }
    }
    function mount_static(): void {
        const keep = host.scrollTop
        toolbar_size.disconnect(); host.style.removeProperty("--rv-offset")
        if (doc) {
            const paper = el("div", "research_view")
            paper.append(to_dom(render_paper(blocks_source(doc.project, doc.name, doc.blocks, doc.authors), env(), "research-view")))
            host.replaceChildren(edit_tools, paper)
        } else if (view) host.replaceChildren(edit_tools, view)
        host.scrollTop = keep
        sync.refresh(); sync.reapply()
    }
    function show(map: HTMLElement | null): void {
        if (map !== current) {
            clear_field()
            paper_position = undefined
            token++; loading = false; doc = undefined
            editing = false; preview = false; availability("checking", false); undo.length = redo.length = 0; apply_edit = undefined
            if (view && home && host.contains(view)) home.append(view)
            view = null; home = null
        }
        visible = true; host.hidden = false; current = map
        const found = map?.querySelector<HTMLElement>(".research_view") ?? desk.querySelector<HTMLElement>(".desk_site_map .research_view") ?? null
        if (found && found !== view) { view = found; home = found.parentElement }
        if (!editing) mount_static()
        if (!doc && !loading) void load()
    }
    function hide(): void {
        visible = false; host.hidden = true; token++; loading = false
        if (view && home && host.contains(view)) home.append(view)
    }
    desk.addEventListener("jazu:overview", event => { const detail = (event as CustomEvent<{ visible: boolean, map: HTMLElement | null }>).detail; detail.visible ? show(detail.map) : hide() }, { signal })

    document.addEventListener("jazu:auth", () => { void get_auth().then(auth => { if (signal.aborted || identity_of(auth) === identity) return; identity = identity_of(auth); token++; loading = false; doc = undefined; editing = false; clear_field(); apply_edit = undefined; pending_edit = false; if (visible) { mount_static(); void load() } }).catch(() => {}) }, { signal })

    let printing: HTMLElement | undefined
    window.addEventListener("beforeprint", () => {
        if (!visible) return
        document.documentElement.dataset.printMenu = "overview"
        if (!doc) return
        const container = el("div", "research_print research_print_live"), main = document.querySelector("main")
        container.append(to_dom(render_paper(blocks_source(doc.project, doc.name, doc.blocks, doc.authors), { lookup: () => undefined, label: labels, lang: document.documentElement.lang || "en", live: true, print: true }, "research-print")))
        for (const mark of container.querySelectorAll("[data-block]")) mark.removeAttribute("data-block")
        main?.append(container); printing = container
    }, { signal })
    window.addEventListener("afterprint", () => { delete document.documentElement.dataset.printMenu; printing?.remove(); printing = undefined }, { signal })
    window.addEventListener("beforeunload", event => { if (doc?.dirty || pending_edit) { event.preventDefault(); event.returnValue = "" } }, { signal })
    return () => { hide(); clear_field(); toolbar_size.disconnect(); abort.abort(); host.remove() }
}
