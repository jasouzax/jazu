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
    const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json", "x-jazu-work": "1", "x-jazu-csrf": auth.csrf }, credentials: "same-origin", body: JSON.stringify(input), signal: AbortSignal.timeout(25000) })
    const result = await response.json()
    if (!response.ok) throw Object.assign(new Error(result.error?.message || t("editor_unavailable")), { code: result.error?.code })
    const actual_node = response.headers.get("x-jazu-editor-node")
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
    let owner = false, dirty = false, saving = false, opening_project = false
    const current = () => { const site = desk.querySelector<HTMLElement>(".desk_site_map")!; return { path: site.dataset.sitePath!, lang: site.dataset.siteLang!, prefix: site.dataset.sitePrefix || "" } }
    const report = (error: unknown) => { const message = error instanceof Error ? error.message : String(error); status.textContent = message; const inline = desk.querySelector(".desk_site_editor_status"); if (inline) inline.textContent = message }
    register_navigation_guard(async () => {
        if (saving || dirty && !window.confirm(t("discard"))) return false
        dirty = false; return true
    }, signal)
    const button = (label: string, run: () => void) => { const node = el("button", label); node.type = "button"; node.addEventListener("click", run); return node }
    async function edit(create = false): Promise<void> {
        if (!owner || saving) return
        const toggle = desk.querySelector<HTMLDetailsElement>('.desk_side_tabs_drop[data-path="site:pages"]'); if (toggle) toggle.open = true
        document.dispatchEvent(new Event("jazu:site-selected"))
        const site = desk.querySelector<HTMLElement>(".desk_site_map")!, address = current()
        if (dirty && !window.confirm(t("discard"))) return
        const project = create && /^\/projects(?:\/|$)/.test(address.path)
        const source: Editor_Page = create ? { editable: true, name: project ? "" : t("new_page"), info: "", blocks: project ? [] : [{ tag: "hero", attrs: { name: t("new_page"), info: "" }, text: "", children: [] }] } : await command({ action: "read", ...address })
        if (signal.aborted) return
        if (!source.editable) throw new Error(source.reason)
        dirty = false
        site.querySelector(".desk_site_editor")?.remove()
        const form = el("form"), blocks = structuredClone(source.blocks || [])
        form.className = "desk_site_editor"
        if (project) form.dataset.projectCreate = ""
        const heading = el("h2", project ? t("create_project") : create ? t("create_page") : t("edit_page")), block_list = el("div")
        form.append(heading)
        if (project) form.append(el("p", t("project_intro")))
        function field(parent: HTMLElement, label: string, value: string, change: (value: string) => void, multiline = false) {
            const wrap = el("label", label), input = multiline ? el("textarea") : el("input")
            input.value = value; input.addEventListener("input", () => { dirty = true; change(input.value) }); wrap.append(input); parent.append(wrap); return input
        }
        let path = address.path, name = source.name || "", info = source.info || ""
        let project_slug = "", custom_id = false
        let id_input: HTMLInputElement | HTMLTextAreaElement | undefined
        const name_input = field(form, project ? t("project_name") : t("page_name"), name, value => {
            name = value
            if (project && !custom_id) { project_slug = value.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 63); id_input!.value = project_slug; path = `/projects/${project_slug}` }
        })
        name_input.required = true
        if (project) {
            id_input = field(form, t("project_id"), "", value => { custom_id = true; project_slug = value; path = `/projects/${value}` })
            id_input.required = true; id_input.setAttribute("pattern", "[a-z0-9]+(?:-[a-z0-9]+)*"); id_input.setAttribute("maxlength", "63")
        } else if (create) field(form, t("path"), address.path === "/" ? "/new-page" : address.path + "/new-page", value => path = value).dispatchEvent(new Event("input"))
        field(form, t("description"), info, value => info = value, true)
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
                        input.addEventListener("change", () => { dirty = true; node.attrs[key] = String(input.checked) }); label.append(input); box.append(label)
                    } else field(box, key === "name" && node.tag === "hero" ? t("title") : key === "info" ? t("paragraph") : field_name(key), node.attrs[key] || "", value => { if (value) node.attrs[key] = value; else delete node.attrs[key] }, key === "info")
                }
                if (node.tag === "hero" || !rule) field(box, t("body"), node.text, value => {
                    node.text = value
                    if (node.parts) { let first = true; node.parts = node.parts.map(part => { if (typeof part !== "string") return part; const text = first ? value : ""; first = false; return text }); if (first) node.parts.unshift(value) }
                }, true)
                const remove = button(t("remove").replace("{kind}", kind_name(node.tag)), () => { const index = list.indexOf(node); list.splice(index, 1); if (owner_block?.parts) owner_block.parts = owner_block.parts.filter(part => part !== index).map(part => typeof part === "number" && part > index ? part - 1 : part); dirty = true; draw() })
                box.append(remove, button(t("move_up"), () => { const index = list.indexOf(node); if (index > 0) { list.splice(index, 1); list.splice(index - 1, 0, node); dirty = true; draw() } }))
                for (const child of node.children) block(child, node.children, box, node)
                const addable = node.tag === "hero" ? ["item", "action"] : node.tag === "expertise" ? ["skill", "stack"] : []
                for (const tag of addable) box.append(button(t("add").replace("{kind}", kind_name(tag)), () => { node.parts?.push(node.children.length); node.children.push({ tag, attrs: {}, text: "", children: [] }); dirty = true; draw() }))
                parent.append(box)
            }
            for (const node of blocks) block(node, blocks, block_list)
        }
        form.append(block_list); draw()
        if (!project) for (const tag of ["hero", "expertise"]) form.append(button(t("add").replace("{kind}", kind_name(tag)), () => { blocks.push({ tag, attrs: {}, text: "", children: [] }); dirty = true; draw() }))
        const save = el("button", project ? t("create_project") : t("save")), cancel = button(t("cancel"), () => { if (!dirty || window.confirm(t("discard"))) { dirty = false; form.remove() } }), inline_status = el("p")
        inline_status.className = "desk_site_editor_status"; inline_status.setAttribute("role", "status")
        const actions = el("div"); actions.className = "desk_site_editor_actions"; actions.append(save, cancel, inline_status)
        save.type = "submit"; form.insertBefore(actions, block_list)
        form.addEventListener("submit", event => {
            event.preventDefault()
            if (project && !valid_subdomain_id(project_slug)) { inline_status.textContent = t("project_invalid_id"); id_input?.focus(); return }
            saving = true; form.inert = true; inline_status.textContent = status.textContent = t("saving")
            const endpoint = editor_endpoint(project)
            void command({ action: create ? "create" : "edit", ...(project ? { target: "project", project: project_slug } : {}), path, lang: address.lang, revision: source.revision, name, info, blocks }, false, endpoint).then(async () => {
                dirty = false; saving = false; form.remove(); status.textContent = t("saved")
                const url = new URL(location.href); url.pathname = address.prefix + (path === "/" ? "/" : path)
                if (!create) url.pathname = location.pathname
                await navigate(url, create)
            }).catch(report).finally(() => { saving = false; form.inert = false })
        })
        site.prepend(form)
        if (matchMedia("(orientation: portrait)").matches) document.getElementById("head_menu")?.removeAttribute("open")
        form.scrollIntoView(); heading.tabIndex = -1; heading.focus()
    }
    const edit_button = option_button(t("edit_page"), "edit", () => { void edit().catch(report) })
    const create_button = option_button(t("new_page"), "file_new", () => { void edit(true).catch(report) })
    const remove_button = option_button(t("delete_page"), "delete", () => {
        if (!owner || saving || !window.confirm(t("delete_confirm"))) return
        saving = true
        void (async () => { const address = current(), source = await command({ action: "read", ...address }); await command({ action: "delete", ...address, revision: source.revision }); dirty = false; saving = false; const url = new URL(location.href); url.pathname = url.pathname.slice(0, url.pathname.replace(/\/$/, "").lastIndexOf("/")) || "/"; await navigate(url, true) })().catch(report).finally(() => saving = false)
    })
    const manage_label = () => document.documentElement.lang.startsWith("ja") ? "コンテンツ管理" : "Manage content"
    const manage_button = option_button(manage_label(), "folder", () => { if (owner) { const endpoint = editor_endpoint(); open_manager(input => command(input, false, endpoint)) } })
    const controls = option_group(t("menu"), edit_button, create_button, remove_button, manage_button)
    const codebase_button = option_button(t("open_repository"), "folder_new", () => { void open_codebase().catch(report) }), run_button = option_button(t("project_run"), "window", () => { void open_codebase(true).catch(report) })
    const settings_button = option_button(t("project_settings"), "edit", () => { void open_settings().catch(report) })
    const project_controls = option_group(t("project_codebase"), codebase_button, run_button, settings_button)
    project_controls.hidden = true
    const private_button = option_button(t("project_private_list"), "edit", () => { void open_private().catch(report) })
    private_button.hidden = true
    tools.append(controls, project_controls, private_button, status)
    const release = mount_options(panel, tools)
    function paint() {
        controls.hidden = !owner
        project_controls.hidden = !owner || !project_id(desk)
        private_button.hidden = !owner || !/\/projects\/?$/.test(location.pathname)
        for (const [button, key] of [[codebase_button, "open_repository"], [run_button, "project_run"], [settings_button, "project_settings"], [private_button, "project_private_list"]] as const) { button.title = t(key); button.lastElementChild!.textContent = t(key) }
        project_controls.querySelector(".desk_option_caption")!.textContent = t("project_codebase")
        for (const [button, key] of [[edit_button, "edit_page"], [create_button, "new_page"], [remove_button, "delete_page"]] as const) { button.title = t(key); button.lastElementChild!.textContent = t(key) }
        controls.querySelector(".desk_option_caption")!.textContent = t("menu")
        if (!owner) { desk.querySelector(".desk_site_editor")?.remove(); close_manager(); dirty = false; forget_projects() }
        const site = desk.querySelector<HTMLElement>(".desk_site_map")
        const bar = site?.querySelector(".desk_site_tools")
        if (bar) {
            bar.replaceChildren()
            if (owner && !site?.hasAttribute("data-site-outline")) bar.append(button(text("mode_edit"), () => { void edit().catch(report) }))
        }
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
        const list = await private_project_list({ lang: address.lang, command: input => command(input, false, endpoint), text, choose: id => { void open_settings(id).catch(report) } })
        if (signal.aborted) return
        dirty = false; site.querySelector(".desk_site_editor")?.remove(); site.prepend(list)
        const toggle = desk.querySelector<HTMLDetailsElement>('.desk_side_tabs_drop[data-path="site:pages"]'); if (toggle) toggle.open = true
        document.dispatchEvent(new Event("jazu:site-selected"))
        list.scrollIntoView(); list.querySelector("h2")!.focus()
    }
    async function open_settings(chosen?: string): Promise<void> {
        const id = chosen ?? project_id(desk), address = current(), site = desk.querySelector<HTMLElement>(".desk_site_map")!
        if (!owner || saving || !id || dirty && !window.confirm(t("discard"))) return
        const endpoint = editor_endpoint(true)
        const leave = async (listing: boolean) => { const url = new URL(location.href); if (listing) url.pathname = address.prefix + "/projects"; status.textContent = t("saved"); await navigate(url, true) }
        const form = await project_settings_form({ id, lang: address.lang, command: input => command(input, false, endpoint), text, dirty: value => dirty = value, saved: visibility => { void leave(visibility === "private").catch(report) }, removed: () => { void leave(true).catch(report) } })
        if (signal.aborted || !chosen && id !== project_id(desk)) return
        dirty = false; site.querySelector(".desk_site_editor")?.remove(); site.prepend(form)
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
    document.addEventListener("jazu:auth", auth, { signal }); document.addEventListener("jazu:site-selected", paint, { signal }); auth(); paint()
    return () => { abort.abort(); if (terminal_hooks.prepare === prepare_terminal) terminal_hooks.prepare = async () => {}; release(); tools.remove(); forget_projects() }
}
