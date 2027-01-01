import { site_page_path } from "../site/root.ts"
import { state, text } from "../index.ts"
import { get_auth, account_key } from "../work/sign.ts"
import { navigate } from "../site/spa.ts"
import { register_navigation_guard } from "../site/navigation.ts"
import { owner_link } from "../server/owner.ts"
import { active_compute } from "./computes.ts"
import { mount_options, option_button, option_group } from "./options.ts"
import { hero_rule } from "../../shared/content/tags/hero.ts"
import { expertise_rule } from "../../shared/content/tags/expertise.ts"
import { skill_rule } from "../../shared/content/tags/skill.ts"
import { stack_rule } from "../../shared/content/tags/stack.ts"
import { action_rule } from "../../shared/content/tags/action.ts"
import { item_rule } from "../../shared/content/tags/item.ts"
import type { Tag_Rule } from "../../shared/content/rule.ts"
import type { Content_Block, Editor_Command, Editor_Page } from "../../shared/content/editor.ts"
import { open_project, forget_projects, project_id } from "./projects.ts"
import { valid_subdomain_id } from "../../shared/content/ids.ts"
import { project_settings_form, private_project_list } from "./project_settings.ts"
import { init_cms, saved_drafts } from "../site/cms.ts"
import { terminal_hooks } from "../window/index.ts"
import { open_manager, close_manager } from "../site/cms_manager.ts"
import { mount_footer_editor, mount_form_editor, footer_group, footer_badge, change_count, view_source, displayed_source, source_connection } from '../site/footer.ts'
import { deserialize, to_dom } from '../../shared/vnode/vnode.tsx'

const vocabulary: Record<string, Tag_Rule> = { hero: hero_rule, expertise: expertise_rule, skill: skill_rule, stack: stack_rule, action: action_rule, item: item_rule }
const t = (key: string) => text(`site_${key}`)
const kind_name = (tag: string) => vocabulary[tag] ? t(`kind_${tag}`) : tag
const field_name = (key: string) => { const label = t(`field_${key}`); return label === `site_field_${key}` ? key : label }
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, value = "") => { const node = document.createElement(tag); node.textContent = value; return node }
function editor_endpoint(project = false): string {
    const editors = owner_link()?.servers.filter(server => server.roles.includes("editor") && (!project || server.roles.includes("repo"))) || []
    const selected = editors.find(server => `server-${server.id}` === active_compute().id) || editors[0]
    return "/api/_/editor" + (selected ? `?node=${encodeURIComponent(selected.id)}` : "")
}
export async function command(input: Editor_Command, polling = false, pinned_endpoint?: string): Promise<any> {
    const auth = await get_auth()
    let endpoint = pinned_endpoint || editor_endpoint(input.target === "project")
    const requested_node = new URL(endpoint, location.href).searchParams.get('node') || ''
    source_connection(requested_node, 'connecting')
    const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json", "x-jazu-work": "1", "x-jazu-csrf": auth.csrf }, credentials: "same-origin", body: JSON.stringify(input), signal: AbortSignal.timeout(25000) }).catch(error => { source_connection(requested_node, 'offline'); throw error })
    const actual_node = response.headers.get("x-jazu-editor-node")
    source_connection(actual_node || requested_node, response.status >= 500 ? 'offline' : 'ready')
    const result = await response.json()
    if (!response.ok) throw Object.assign(new Error(result.error?.message || t("editor_unavailable")), { code: result.error?.code })
    if (result.data && ['read', 'preview', 'settings', 'list'].includes(input.action)) result.data.source_node = actual_node || requested_node || undefined
    if (actual_node) endpoint = `/api/_/editor?node=${encodeURIComponent(actual_node)}`
    if (!polling && result.data?.job) {
        for (let count = 0; count < 900; count++) {
            await new Promise(done => setTimeout(done, 1000))
            let job
            try { job = await command({ action: "status", target:input.target,project:input.project,path: input.path, lang: input.lang, operation: result.data.job }, true, endpoint) }
            catch (error) { if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError" || (error as any).code === "editor_timeout")) continue; throw error }
            if (job.state === "failed") throw new Error(job.error || t("operation_failed"))
            if (job.state === "done") { saved_drafts(job.result, endpoint, account_key(auth)); return job.result }
        }
        throw new Error(t("still_building"))
    }
    saved_drafts(result.data, endpoint, account_key(auth))
    return input.action === "drafts" ? { ...result.data, endpoint } : result.data
}

export function init_sites(desk: HTMLElement): () => void {
    init_cms(command, () => editor_endpoint(!!project_id(desk)))
    const abort = new AbortController(), signal = abort.signal
    const panel = desk.querySelector<HTMLElement>('.desk_side_page[data-path="site:pages"]')
    if (!panel) return () => {}
    const tools = el("div"), status = el("p"); status.setAttribute("role", "status")
    status.className = 'site_foot_message'
    const page_tools = el("div"); page_tools.className = "site_page_editor"
    let close_editor = () => {}
    let owner = false, dirty = false, saving = false, opening_project = false
    const current = () => { const site = desk.querySelector<HTMLElement>(".desk_site_map")!; return { path: site.dataset.sitePath!, lang: site.dataset.siteLang!, prefix: site.dataset.sitePrefix || "" } }
    const report = (error: unknown) => { const message = error instanceof Error ? error.message : String(error); const inline = page_tools.querySelector('.desk_site_editor_status') || desk.querySelector(".desk_site_editor_status"); status.textContent = inline ? '' : message; if (inline) inline.textContent = message }
    register_navigation_guard(async () => {
        if (saving || dirty && !window.confirm(t("discard"))) return false
        dirty = false; return true
    }, signal)
    const button = (label: string, run: () => void) => { const node = el("button", label); node.type = "button"; node.addEventListener("click", run); return node }
    async function edit(create = false): Promise<void> {
        if (!owner || saving) return
        const sites_toggle = desk.querySelector<HTMLDetailsElement>('.desk_side_tabs_drop[data-path="site:pages"]'); if (sites_toggle) sites_toggle.open = true
        document.dispatchEvent(new Event("jazu:site-selected"))
        const site = desk.querySelector<HTMLElement>(".desk_site_map")!, address = current()
        if (dirty && !window.confirm(t("discard"))) return
        const project = create && /^\/projects(?:\/|$)/.test(address.path)
        const note = create && /^\/notes(?:\/|$)/.test(address.path), resource = project || note
        const origin = displayed_source() ? `/api/_/editor?node=${encodeURIComponent(displayed_source())}` : editor_endpoint(project)
        const source: Editor_Page & { source_node?: string } = create ? { editable: true, name: resource ? "" : t("new_page"), info: "", blocks: resource ? [] : [{ tag: "hero", attrs: { name: t("new_page"), info: "" }, text: "", children: [] }] } : await command({ action: "read", ...address }, false, origin)
        if (signal.aborted || !owner) return
        if (!source.editable) throw new Error(source.reason)
        status.textContent = ''
        dirty = false
        site.querySelector(".desk_site_editor")?.remove()
        close_editor()
        const source_endpoint = source.source_node ? `/api/_/editor?node=${encodeURIComponent(source.source_node)}` : origin
        const form = el("form")
        form.id = `site-editor-${crypto.randomUUID()}`
        view_source(form, source.source_node)
        let blocks = structuredClone(source.blocks || [])
        let path = create && !project ? address.path === "/" ? "/new-page" : address.path + "/new-page" : address.path, name = source.name || "", info = source.info || ""
        let project_slug = "", custom_id = false
        const snapshot = () => ({ path, name, info, project_slug, custom_id, blocks: structuredClone(blocks) })
        type Snapshot = ReturnType<typeof snapshot>
        const baseline = snapshot(), undo: Snapshot[] = [], redo: Snapshot[] = []
        const changes = () => change_count({ path: baseline.path, name: baseline.name, info: baseline.info, blocks: baseline.blocks }, { path, name, info, blocks })
        function record(change: () => void) {
            const before = snapshot(); change()
            if (change_count(before, snapshot())) { undo.push(before); if (undo.length > 80) undo.shift(); redo.length = 0 }
            dirty = create || changes() > 0; refresh()
        }
        form.className = "desk_site_editor"
        if (project) form.dataset.projectCreate = ""
        const heading = el("h2", project ? t("create_project") : note ? t("create_note") : create ? t("create_page") : t("edit_page")), block_list = el("div")
        form.append(heading)
        if (project) form.append(el("p", t("project_intro")))
        function field(parent: HTMLElement, label: string, value: string, change: (value: string) => void, multiline = false) {
            const wrap = el("label", label), input = multiline ? el("textarea") : el("input")
            input.value = value; input.addEventListener("input", () => record(() => change(input.value))); wrap.append(input); parent.append(wrap); return input
        }
        let id_input: HTMLInputElement | HTMLTextAreaElement | undefined
        const name_input = field(form, project ? t("project_name") : note ? t("note_name") : t("page_name"), name, value => {
            name = value
            if (resource && !custom_id) { project_slug = value.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 63); id_input!.value = project_slug; path = project ? `/projects/${project_slug}` : `${address.path}/${project_slug}` }
        })
        name_input.required = true
        if (resource) {
            id_input = field(form, note ? t("note_id") : t("project_id"), "", value => { custom_id = true; project_slug = value; path = project ? `/projects/${value}` : `${address.path}/${value}` })
            id_input.required = true; id_input.setAttribute("pattern", note ? "[a-z0-9][a-z0-9_\\-]*" : "[a-z0-9]+(?:-[a-z0-9]+)*"); id_input.setAttribute("maxlength", "63")
        }
        const path_input = create && !resource ? field(form, t("path"), path, value => path = value) : undefined
        const info_input = field(form, t("description"), info, value => info = value, true)
        if (project) {
            const codebase = el("section"), title = el("h3", t("project_codebase"))
            codebase.className = "desk_project_codebase"
            codebase.append(title, el("p", t("project_storage")), el("p", t("project_tools")))
            form.append(codebase)
        }
        function draw() {
            block_list.replaceChildren()
            function block(node: Content_Block, list: Content_Block[], parent: HTMLElement, owner_block?: Content_Block) {
                const box = el("fieldset"), legend = el("legend", kind_name(node.tag))
                box.append(legend)
                const rule = vocabulary[node.tag]
                for (const key of rule?.attrs || Object.keys(node.attrs)) {
                    if (rule?.bools?.includes(key)) {
                        const label = el("label", field_name(key)), input = el("input"); input.type = "checkbox"; input.checked = node.attrs[key] === "true"
                        input.addEventListener("change", () => record(() => { node.attrs[key] = String(input.checked) })); label.append(input); box.append(label)
                    } else field(box, key === "name" && node.tag === "hero" ? t("title") : key === "info" ? t("paragraph") : field_name(key), node.attrs[key] || "", value => { if (value) node.attrs[key] = value; else delete node.attrs[key] }, key === "info")
                }
                if (node.tag === "hero" || !rule) field(box, t("body"), node.text, value => {
                    node.text = value
                    if (node.parts) { let first = true; node.parts = node.parts.map(part => { if (typeof part !== "string") return part; const text = first ? value : ""; first = false; return text }); if (first) node.parts.unshift(value) }
                }, true)
                const remove = button(t("remove").replace("{kind}", kind_name(node.tag)), () => record(() => { const index = list.indexOf(node); list.splice(index, 1); if (owner_block?.parts) owner_block.parts = owner_block.parts.filter(part => part !== index).map(part => typeof part === "number" && part > index ? part - 1 : part); draw() }))
                box.append(remove, button(t("move_up"), () => record(() => { const index = list.indexOf(node); if (index > 0) { list.splice(index, 1); list.splice(index - 1, 0, node); draw() } })))
                for (const child of node.children) block(child, node.children, box, node)
                const addable = node.tag === "hero" ? ["item", "action"] : node.tag === "expertise" ? ["skill", "stack"] : []
                for (const tag of addable) box.append(button(t("add").replace("{kind}", kind_name(tag)), () => record(() => { node.parts?.push(node.children.length); node.children.push({ tag, attrs: {}, text: "", children: [] }); draw() })))
                parent.append(box)
            }
            for (const node of blocks) block(node, blocks, block_list)
        }
        form.append(block_list); draw()
        if (!resource) for (const tag of ["hero", "expertise"]) form.append(button(t("add").replace("{kind}", kind_name(tag)), () => record(() => { blocks.push({ tag, attrs: {}, text: "", children: [] }); draw() })))
        let preview: HTMLElement | undefined
        const save = el('button', t('save'))
        save.type = 'submit'; save.setAttribute('form', form.id)
        save.className = 'site_page_save'
        const back = button(text('note_undo'), () => history(true)), forward = button(text('note_redo'), () => history(false))
        const cancel = button(t('cancel'), () => { dirty = false; close_editor(); paint() })
        const toggle = button(text('site_overview_preview'), () => {
            if (preview) { preview.remove(); preview = undefined; form.hidden = false; toggle.setAttribute('aria-pressed', 'false'); return }
            if (!form.reportValidity()) return
            toggle.disabled = true
            void command({ action: 'preview', path, lang: address.lang, name, info, blocks }, false, source_endpoint).then(result => {
                if (!form.isConnected) return
                const tree = to_dom(deserialize(result.payload.main)) as HTMLElement
                const content = tree.matches?.('.desk_site_map') ? tree : tree.querySelector('.desk_site_map')
                if (!content) throw new Error(t('operation_failed'))
                preview = el('section'); preview.className = 'desk_site_preview'; preview.append(...content.childNodes)
                view_source(preview, result.source_node || source.source_node)
                form.hidden = true; site.prepend(preview); toggle.setAttribute('aria-pressed', 'true')
            }).catch(report).finally(() => { toggle.disabled = false })
        })
        const inline_status = el('p'); inline_status.className = 'desk_site_editor_status site_foot_message'; inline_status.setAttribute('role', 'status')
        page_tools.dataset.editing = 'true'
        page_tools.hidden = false
        page_tools.replaceChildren(footer_group(back, forward), footer_group(cancel, toggle, save), inline_status)
        mount_footer_editor(page_tools)
        close_editor = () => { preview?.remove(); form.remove(); page_tools.replaceChildren(); delete page_tools.dataset.editing; close_editor = () => {} }
        function refresh() {
            back.disabled = !undo.length; forward.disabled = !redo.length; save.disabled = !create && !dirty
            footer_badge(save, changes() || (create ? 1 : 0))
        }
        function history(backwards: boolean) {
            const from = backwards ? undo : redo, to = backwards ? redo : undo
            if (!from.length) return
            to.push(snapshot()); const value = from.pop()!
            path = value.path; name = value.name; info = value.info; project_slug = value.project_slug; custom_id = value.custom_id; blocks = value.blocks
            name_input.value = name; info_input.value = info
            if (path_input) path_input.value = path
            if (id_input) id_input.value = project_slug
            preview?.remove(); preview = undefined; form.hidden = false; toggle.setAttribute('aria-pressed', 'false')
            draw(); dirty = create || changes() > 0; refresh()
        }
        dirty = create; refresh()
        form.addEventListener("submit", event => {
            event.preventDefault()
            if (project && !valid_subdomain_id(project_slug)) { inline_status.textContent = t("project_invalid_id"); id_input?.focus(); return }
            saving = true; form.inert = page_tools.inert = true; inline_status.textContent = status.textContent = t("saving")
            const endpoint = source_endpoint
            void command({ action: create ? "create" : "edit", ...(project ? { target: "project", project: project_slug } : note ? { kind: "note" } : {}), path, lang: address.lang, revision: source.revision, name, info, blocks }, false, endpoint).then(async () => {
                dirty = false; saving = false; close_editor(); status.textContent = ""
                const url = new URL(location.href); url.pathname = address.prefix + (path === "/" ? "/" : path)
                if (!create) url.pathname = location.pathname
                await navigate(url, create)
            }).catch(report).finally(() => { saving = false; form.inert = page_tools.inert = false })
        })
        site.prepend(form)
        if (matchMedia("(orientation: portrait)").matches) document.getElementById("head_menu")?.removeAttribute("open")
        form.scrollIntoView(); heading.tabIndex = -1; heading.focus()
    }
    const edit_button = button(text("mode_edit"), () => { void edit().catch(report) }); edit_button.className = "site_page_edit"
    const create_button = option_button(t("new_page"), "file_new", () => { void edit(true).catch(report) })
    const remove_button = option_button(t("delete_page"), "delete", () => {
        if (!owner || saving || !window.confirm(t("delete_confirm"))) return
        saving = true
        void (async () => { const address = current(), source = await command({ action: "read", ...address }); await command({ action: "delete", ...address, revision: source.revision }); dirty = false; saving = false; const url = new URL(location.href); url.pathname = url.pathname.slice(0, url.pathname.replace(/\/$/, "").lastIndexOf("/")) || "/"; await navigate(url, true) })().catch(report).finally(() => saving = false)
    })
    const manage_label = () => text("cms_title")
    const manage_button = option_button(manage_label(), "folder", () => { if (owner) { const endpoint = editor_endpoint(); open_manager(input => command(input, false, endpoint), key => text(`cms_${key}`), state.data?.icons?.close || "") } })
    const controls = option_group(t("menu"), create_button, remove_button, manage_button)
    const codebase_button = option_button(t("open_repository"), "folder_new", () => { void open_codebase().catch(report) }), run_button = option_button(t("project_run"), "window", () => { void open_codebase(true).catch(report) })
    const settings_button = option_button(t("project_settings"), "edit", () => { void open_settings().catch(report) })
    const project_controls = option_group(t("project_codebase"), codebase_button, run_button, settings_button)
    project_controls.hidden = true
    const private_button = option_button(t("project_private_list"), "edit", () => { void open_private().catch(report) })
    private_button.hidden = true
    tools.append(controls, project_controls, private_button)
    const release = mount_options(panel, tools)
    function paint() {
        status.hidden = !owner
        if (!owner) status.textContent = ''
        mount_footer_editor(status)
        controls.hidden = !owner
        project_controls.hidden = !owner || !project_id(desk)
        private_button.hidden = !owner || !/\/projects\/?$/.test(location.pathname)
        for (const [button, key] of [[codebase_button, "open_repository"], [run_button, "project_run"], [settings_button, "project_settings"], [private_button, "project_private_list"]] as const) { button.title = t(key); button.lastElementChild!.textContent = t(key) }
        project_controls.querySelector(".desk_option_caption")!.textContent = t("project_codebase")
        for (const [button, key] of [[create_button, "new_page"], [remove_button, "delete_page"]] as const) { button.title = t(key); button.lastElementChild!.textContent = t(key) }
        if (/^\/notes(?:\/|$)/.test(current().path)) create_button.title = create_button.lastElementChild!.textContent = t("new_note")
        controls.querySelector(".desk_option_caption")!.textContent = t("menu")
        if (!owner) { close_editor(); desk.querySelector(".desk_site_editor")?.remove(); close_manager(); dirty = false; forget_projects() }
        const site = desk.querySelector<HTMLElement>(".desk_site_map")
        if (!site?.querySelector('.desk_site_editor')) {
            close_editor()
            page_tools.replaceChildren(edit_button); delete page_tools.dataset.editing
        }
        page_tools.hidden = !owner || !!site?.hasAttribute('data-site-outline') && !site.querySelector('.desk_site_editor')
        edit_button.textContent = text('mode_edit'); mount_footer_editor(page_tools)
        for (const link of panel!.querySelectorAll<HTMLAnchorElement>("a[href]")) {
            const selected = site_page_path(new URL(link.href).pathname) === site_page_path(location.pathname)
            const head = link.closest(".desk_side_item_head")
            head?.toggleAttribute("data-selected", selected)
            head?.toggleAttribute("data-focused", selected)
            if (selected) { link.setAttribute("aria-current", "page"); let parent = link.parentElement; while (parent && parent !== panel) { if (parent instanceof HTMLDetailsElement) parent.open = true; parent = parent.parentElement } }
            else link.removeAttribute("aria-current")
        }
    }
    async function open_private(): Promise<void> {
        const address = current(), site = desk.querySelector<HTMLElement>(".desk_site_map")!
        if (!owner || saving || dirty && !window.confirm(t("discard"))) return
        const endpoint = editor_endpoint(true)
        let source_node = ''
        const list = await private_project_list({ lang: address.lang, command: async input => { const data = await command(input, false, endpoint); source_node = data.source_node || ''; return data }, text, choose: id => { void open_settings(id).catch(report) } })
        if (signal.aborted || !owner) return
        view_source(list, source_node)
        close_editor()
        dirty = false; site.querySelector(".desk_site_editor")?.remove(); site.prepend(list)
        const toggle = desk.querySelector<HTMLDetailsElement>('.desk_side_tabs_drop[data-path="site:pages"]'); if (toggle) toggle.open = true
        document.dispatchEvent(new Event("jazu:site-selected"))
        list.scrollIntoView(); list.querySelector("h2")!.focus()
    }
    async function open_settings(chosen?: string): Promise<void> {
        const id = chosen ?? project_id(desk), address = current(), site = desk.querySelector<HTMLElement>(".desk_site_map")!
        if (!owner || saving || !id || dirty && !window.confirm(t("discard"))) return
        const endpoint = editor_endpoint(true)
        const leave = async (listing: boolean) => { const url = new URL(location.href); if (listing) url.pathname = address.prefix + "/projects"; status.textContent = ''; await navigate(url, true) }
        let source_node = ''
        const form = await project_settings_form({ id, lang: address.lang, command: async input => { const data = await command(input, false, endpoint); source_node = data.source_node || source_node; return data }, text, dirty: value => dirty = value, saved: visibility => { void leave(visibility === "private").catch(report) }, removed: () => { void leave(true).catch(report) } })
        if (signal.aborted || !owner || !chosen && id !== project_id(desk)) return
        view_source(form, source_node)
        close_editor()
        dirty = false; site.querySelector(".desk_site_editor")?.remove(); site.prepend(form)
        const release_form = mount_form_editor(form, page_tools, count => dirty = count > 0)
        const removed = new MutationObserver(() => { if (!form.isConnected) { close_editor(); paint() } })
        removed.observe(site, { childList: true })
        close_editor = () => { removed.disconnect(); release_form(); form.remove(); close_editor = () => {} }
        const toggle = desk.querySelector<HTMLDetailsElement>('.desk_side_tabs_drop[data-path="site:pages"]'); if (toggle) toggle.open = true
        document.dispatchEvent(new Event("jazu:site-selected"))
        if (matchMedia("(orientation: portrait)").matches) document.getElementById("head_menu")?.removeAttribute("open")
        form.scrollIntoView(); form.querySelector("h2")!.focus()
    }
    async function open_codebase(run = false, reveal = true): Promise<void> {
        if (!owner || opening_project || signal.aborted) return
        const endpoint = editor_endpoint(true)
        const id = project_id(desk), current = () => owner && !signal.aborted && id === project_id(desk)
        opening_project = true
        try { await open_project(desk, input => command(input, false, endpoint), run, current, reveal) }
        finally { opening_project = false }
    }
    const prepare_terminal = async () => {
        if (owner && project_id(desk) && ["vfs", "host-computer"].includes(active_compute().id)) await open_codebase(false, false)
    }
    terminal_hooks.prepare = prepare_terminal
    desk.addEventListener("click", event => {
        const summary = (event.target as Element).closest('.desk_side_tabs_drop[data-path="file:///"] > summary')
        if (summary && owner && project_id(desk)) void open_codebase().catch(report)
    }, { signal })
    const auth = () => { void get_auth().then(value => { if (signal.aborted) return; owner = value.user?.role === "owner" && !value.user.step_up; paint() }).catch(() => { owner = false; paint() }) }
    document.addEventListener("click", event => {
        const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href^="#"]')
        if (!link?.hash || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
        let target: HTMLElement | null = null
        try { target = document.getElementById(decodeURIComponent(link.hash.slice(1))) } catch { return }
        if (!target?.closest(".desk_site_map")) return
        const toggle = desk.querySelector<HTMLDetailsElement>('.desk_side_tabs_drop[data-path="site:pages"]')
        if (toggle) toggle.open = true
        if (matchMedia("(orientation: portrait)").matches) document.getElementById("head_menu")?.removeAttribute("open")
        document.dispatchEvent(new Event("jazu:site-selected"))
    }, { signal })
    document.addEventListener("jazu:page", paint, { signal });
    document.addEventListener('jazu:discard-edits', () => { dirty = false; status.textContent = ''; close_editor(); paint() }, { signal })
    document.addEventListener("jazu:auth", auth, { signal }); document.addEventListener("jazu:site-selected", paint, { signal }); auth(); paint()
    return () => { abort.abort(); if (terminal_hooks.prepare === prepare_terminal) terminal_hooks.prepare = async () => {}; release(); close_editor(); page_tools.remove(); status.remove(); tools.remove(); forget_projects() }
}
