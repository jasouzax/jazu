/** The Overview map as a research document: everyone reads the published paper; the owner and listed collaborators
 * (when the Editor node is active) get live block editing. Printing the open Overview uses the paper layout.
 */
import { text } from "../index.ts"
import { command } from "./sites.ts"
import { init_sync } from "./overview_sync.ts"
import { to_dom } from "../../shared/vnode/vnode.tsx"
import { render_paper, type paper_env } from "../../shared/research/render.tsx"
import { block_kinds, block_xml, blocks_source, templates, xml_blocks, type block_kind } from "../../shared/research/blocks.ts"
import type { Content_Block, Editor_Research } from "../../shared/content/editor.ts"

type live = { project: string, lang: string, name: string, revision: string, blocks: Content_Block[], dirty: boolean }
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
    const sync = init_sync(desk, host, () => current?.closest<HTMLElement>(".desk_side_page") ?? null, signal)
    const ids = () => { const match = location.pathname.match(/^\/projects\/([^/]+)/); return { project: match?.[1] ?? "", lang: document.documentElement.lang || "en" } }
    const say = (message: string) => { if (status) status.textContent = message }

    const locate = (path: string) => {
        const steps = path.split(".").map(Number); let list = doc!.blocks, parent: Content_Block | undefined
        for (const step of steps.slice(0, -1)) { parent = list[step]; list = parent.children }
        return { list, index: steps.at(-1)!, node: list[steps.at(-1)!], parent, parent_path: steps.slice(0, -1).join(".") }
    }
    const change = (mutate: () => void) => { mutate(); doc!.dirty = true; render() }
    const insert = (path: string, kind: block_kind | "subsection") => {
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
        const where = locate(path)
        if (where.node.tag === "point" && where.node.children.length && !window.confirm(text("site_discard"))) return
        change(() => { where.list.splice(where.index, 1); if (where.parent) touch(where.parent) })
    }
    const ensure = (tag: "header" | "abstract" | "keywords") => {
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
    function edit(path: string, row: HTMLElement, content: HTMLElement): void {
        if (row.querySelector(".desk_overview_form")) return
        const where = locate(path), form = el("form", "desk_overview_form"), error = el("p", "desk_overview_error"); error.setAttribute("role", "alert")
        const field = where.node.tag === "point" ? el("input") : el("textarea"), apply = el("button", "", text("site_save")), cancel = button(text("site_cancel"), "", () => { form.remove(); content.hidden = false })
        apply.type = "submit"
        if (field instanceof HTMLInputElement) { field.value = where.node.attrs.name ?? ""; field.required = true; field.maxLength = 300 }
        else { field.value = block_xml(where.node); field.rows = Math.min(18, field.value.split("\n").length + 2); field.spellcheck = false }
        field.setAttribute("aria-label", t("edit"))
        form.append(field, apply, cancel, error)
        form.addEventListener("submit", event => {
            event.preventDefault()
            try {
                if (field instanceof HTMLInputElement) { const name = field.value.trim(); if (!name) throw new Error(t("name_required")); change(() => { where.node.attrs.name = name }) }
                else { const parsed = xml_blocks(field.value); if (parsed.length !== 1 || (parsed[0].tag !== where.node.tag && !(where.parent === undefined ? false : block_kinds.includes(parsed[0].tag as block_kind)))) throw new Error(t("one_block")); change(() => { where.list[where.index] = parsed[0] }) }
            } catch (problem) { error.textContent = problem instanceof Error ? problem.message : String(problem) }
        })
        content.hidden = true; row.append(form); field.focus()
    }
    function decorate(paper: HTMLElement): void {
        for (const content of [...paper.querySelectorAll<HTMLElement>("[data-block]")]) {
            const path = content.dataset.block!, row = el("div", "desk_overview_row")
            row.dataset.path = path; row.dataset.tag = locate(path).node.tag
            const add = button("+", "desk_overview_add", () => chooser(path, add), t("add"))
            content.replaceWith(row)
            row.append(button("×", "desk_overview_delete", () => remove(path), t("delete")), content, add)
            content.addEventListener("click", event => { if (!(event.target as Element).closest("a")) edit(path, row, content) })
            content.tabIndex = 0; content.setAttribute("aria-label", `${t("edit")}: ${content.textContent?.slice(0, 60) ?? ""}`)
            content.addEventListener("keydown", event => { if (event.key === "Enter" && event.target === content) { event.preventDefault(); edit(path, row, content) } })
        }
    }
    const env = (): paper_env => ({ lookup: () => undefined, label: labels, lang: document.documentElement.lang || "en", live: true })
    function render(): void {
        if (!doc) return
        const keep = host.scrollTop, bar = el("div", "desk_overview_bar")
        status = el("p", "desk_overview_status"); status.setAttribute("role", "status")
        const save = button(text("site_save"), "desk_overview_save", () => void persist()), discard = button(text("site_cancel"), "desk_overview_discard", () => { if (!doc!.dirty || window.confirm(text("site_discard"))) void load() })
        save.disabled = discard.disabled = !doc.dirty
        for (const tag of ["header", "abstract", "keywords"] as const) if (!doc.blocks.some(block => block.tag === tag)) bar.append(button(`+ ${t(tag)}`, "desk_overview_tool", () => ensure(tag)))
        if (!doc.blocks.some(block => block.tag === "point")) bar.append(button(`+ ${t("point")}`, "desk_overview_tool", () => change(() => { doc!.blocks.push(xml_blocks(templates.point)[0]) })))
        bar.append(save, discard, status)
        const paper = to_dom(render_paper(blocks_source(doc.project, doc.name, doc.blocks), env(), "research-live")) as HTMLElement
        decorate(paper)
        host.replaceChildren(bar, el("div", "research_view research_view_live"))
        host.querySelector(".research_view")!.append(paper); host.scrollTop = keep
        sync.refresh(); sync.reapply()
    }
    async function load(): Promise<void> {
        const { project, lang } = ids(), mine = ++token
        if (!project) return
        loading = true
        try {
            const result = await command({ action: "read", target: "research", project, lang, path: "/" }) as Editor_Research
            if (mine !== token || !visible) return
            if (!result.editable || !result.blocks || !result.revision) { doc = undefined; mount_static(); return }
            doc = { project, lang, name: result.name ?? project, revision: result.revision, blocks: result.blocks, dirty: false }; render()
        } catch { if (mine === token) { doc = undefined; mount_static() } }
        finally { if (mine === token) loading = false }
    }
    async function persist(): Promise<void> {
        if (!doc?.dirty) return
        const saving = doc; say(text("site_saving"))
        try {
            await command({ action: "edit", target: "research", project: saving.project, lang: saving.lang, path: "/", revision: saving.revision, blocks: saving.blocks })
            await load(); say(text("site_saved"))
        } catch (problem) { say(problem instanceof Error ? problem.message : text("site_operation_failed")) }
    }
    function mount_static(): void {
        if (view && host.contains(view)) { host.hidden = false; sync.refresh(); return }
        if (view) host.replaceChildren(view)
        sync.refresh(); sync.reapply()
    }
    function show(map: HTMLElement | null): void {
        if (map !== current) {
            token++; loading = false; doc = undefined
            if (view && home && host.contains(view)) home.append(view)
            view = null; home = null
        }
        visible = true; host.hidden = false; current = map
        const found = map?.querySelector<HTMLElement>(".research_view") ?? null
        if (found && found !== view) { view = found; home = found.parentElement }
        if (view && !doc) { host.replaceChildren(view); sync.refresh(); sync.reapply() }
        if (!doc && !loading) void load()
    }
    function hide(): void {
        visible = false; host.hidden = true; token++; loading = false
        if (view && home && host.contains(view)) home.append(view)
    }
    desk.addEventListener("jazu:overview", event => { const detail = (event as CustomEvent<{ visible: boolean, map: HTMLElement | null }>).detail; detail.visible ? show(detail.map) : hide() }, { signal })

    let printing: HTMLElement | undefined
    window.addEventListener("beforeprint", () => {
        if (!visible) return
        document.documentElement.dataset.printMenu = "overview"
        if (!doc) return
        const container = el("div", "research_print research_print_live"), main = document.querySelector("main")
        container.append(to_dom(render_paper(blocks_source(doc.project, doc.name, doc.blocks), { lookup: () => undefined, label: labels, lang: document.documentElement.lang || "en", live: true, print: true }, "research-print")))
        for (const mark of container.querySelectorAll("[data-block]")) mark.removeAttribute("data-block")
        main?.append(container); printing = container
    }, { signal })
    window.addEventListener("afterprint", () => { delete document.documentElement.dataset.printMenu; printing?.remove(); printing = undefined }, { signal })
    window.addEventListener("beforeunload", event => { if (doc?.dirty) { event.preventDefault(); event.returnValue = "" } }, { signal })
    return () => { hide(); abort.abort(); host.remove() }
}
