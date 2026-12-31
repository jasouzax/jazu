/* The owner's content manager: every page, project, event and note, resource files, and uploaded packages. */
import { render_form, button, picker, type Cms_Schema } from "./cms_form.ts"
import { check_required, confirm_box } from "./cms_fields.ts"
import { plugin_tag, starter_files } from "./cms_plugin.ts"
import { zip_blob } from "../window/folder/files.ts"
import { settings_view } from "./cms_settings.ts"
import { files_for, pick_file } from "./cms_pick.ts"
import { markdown_dialog, markdown_pane } from "./cms_markdown.ts"
import { content_target, new_entry, translate_entry, type Starter } from "./cms_templates.ts"
import { ask_value } from "./dialog.ts"
import { navigate } from "./spa.ts"
import { upload_file, type Editor_Client } from "./upload.ts"
import type { Cms_Entry, Cms_Listing, Content_Block, Editor_Command } from "../../shared/content/editor.ts"

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => { const node = document.createElement(tag); node.textContent = text; return node }

export function close_manager(): void { document.querySelector(".cms_dialog")?.remove() }

export function open_manager(command: Editor_Client, t: (key: string) => string, close_icon: string): void {
    close_manager()
    const language = document.documentElement.lang
    const send = (input: Omit<Editor_Command, "path" | "lang">) => command({ path: "/", lang: language, ...input })
    const dialog = h("dialog"), head = h("header"), body = h("div"), status = h("p")
    let dirty = false, busy = false, schema: Cms_Schema | undefined
    dialog.className = "cms_dialog"; body.className = "cms_body"; status.setAttribute("role", "status")
    dialog.setAttribute("aria-label", t("title"))
    const sure = (message: string) => confirm_box(message, t("ok"), t("cancel"))
    const leave = async () => { if (dirty && !await sure(t("discard"))) return false; dirty = false; return true }
    const close = async () => { if (!busy && await leave()) dialog.remove() }
    dialog.addEventListener("cancel", event => { event.preventDefault(); void close() })
    // Keys typed in the manager must not reach the desktop's shortcuts behind it.
    dialog.addEventListener("keydown", event => event.stopPropagation())
    head.append(h("strong", t("title")), ...(["content", "files", "packages", "site"] as const).map(tab => button(t(tab), () => { void leave().then(yes => { if (yes) void run(() => show[tab]()) }) })), button(t("close"), close))
    const navigation = [...head.querySelectorAll("button")]
    dialog.append(head, status, body)
    document.body.append(dialog); dialog.showModal()

    async function run(task: () => Promise<void>): Promise<void> {
        if (busy) return
        busy = true; body.inert = true; status.textContent = t("working")
        for (const control of navigation) control.disabled = true
        try { await task(); if (status.textContent === t("working")) status.textContent = "" }
        catch (error) { status.textContent = error instanceof Error ? error.message : String(error) }
        finally { busy = false; body.inert = false; for (const control of navigation) control.disabled = false }
    }
    const listing = async (): Promise<Cms_Listing> => send({ action: "cms_list" })
    async function store_upload(file: File, folder = "content/media"): Promise<string> {
        const upload = await upload_file(command, file, done => status.textContent = `${t("upload")} ${Math.round(done * 100)}%`)
        const clean = file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").replace(/^\.+/, "") || "file"
        const dot = clean.lastIndexOf("."), stem = dot > 0 ? clean.slice(0, dot) : clean, extension = dot > 0 ? clean.slice(dot) : ""
        const taken = new Set((await listing()).files.map(item => item.path.toLowerCase()))
        let path = `${folder.replace(/\/+$/, "")}/${clean}`
        for (let index = 2; taken.has(path.toLowerCase()); index++) path = `${folder.replace(/\/+$/, "")}/${stem}-${index}${extension}`
        await send({ action: "file_write", file: path, upload })
        status.textContent = t("saved")
        return path.slice("content".length)
    }

    async function content_list(): Promise<void> {
        const data = await listing(), list = h("ul"), search = h("input")
        schema ??= await send({ action: "cms_schema" }) as Cms_Schema
        search.type = "search"; search.placeholder = t("search"); search.setAttribute("aria-label", t("search"))
        const draw = () => {
            const needle = search.value.toLowerCase()
            list.replaceChildren(...data.entries.filter(entry => `${entry.tag} ${entry.key} ${entry.name} ${entry.lang} ${entry.file}`.toLowerCase().includes(needle)).map(entry => {
                const item = h("li"), open = button(`${entry.tag} · ${entry.name || entry.key} ${entry.lang ? `[${entry.lang}]` : ""}${entry.draft ? ` · ${t("draft")}` : ""}`, () => { void run(() => edit_entry(entry)) })
                open.title = entry.file
                item.append(open, h("small", entry.key)); return item
            }))
        }
        search.addEventListener("input", draw); draw()
        body.replaceChildren(picker(t("new"), schema.roots, tag => { void create(tag, data) }), search, list)
    }

    async function create(tag: string, data: Cms_Listing): Promise<void> {
        const title = await ask_value({ title: t("new"), label: t("title_label"), hint: t("title_hint"), confirm: t("ok"), cancel: t("cancel"), close: t("close"), close_icon, required: t("required"), validate: () => null })
        if (!title) { await run(content_list); return }
        const draft = new_entry(tag, title, schema!.languages[0], new Date().toISOString().slice(0, 10), schema!.rules[tag]?.required ?? [], new Set(data.entries.map(entry => entry.key)))
        await run(() => edit_entry(undefined, draft))
    }
    /** Writes the files a new entry points to; existing files are kept as they are. */
    async function write_starters(starters: Starter[], value: Content_Block): Promise<void> {
        const taken = new Set((await listing()).files.map(item => item.path)), used = JSON.stringify(value)
        for (const starter of starters) {
            const tail = starter.file.slice(starter.file.lastIndexOf("/", starter.file.lastIndexOf("/") - 1) + 1)
            if (taken.has(starter.file) || !used.includes(tail)) continue
            const text = starter.from ? (await send({ action: "file_read", file: starter.from }) as { text?: string }).text : starter.text
            await send({ action: "file_write", file: starter.file, text: text ?? "" })
        }
    }

    async function edit_entry(entry?: Cms_Entry, draft?: { block: Content_Block, starters: Starter[] }): Promise<void> {
        schema = await send({ action: "cms_schema" }) as Cms_Schema
        const source = entry ? await send({ action: "cms_read", file: entry.file, entry: entry.index }) as { revision: string, block: Content_Block, xml: string } : undefined
        const block = source?.block ?? draft!.block
        const area = h("textarea"), view = h("div"), actions = h("div")
        area.className = "cms_source"; area.spellcheck = false; area.setAttribute("aria-label", t("xml"))
        actions.className = "cms_actions"
        let raw = false
        dirty = !!draft
        const changed = () => { dirty = true }
        area.addEventListener("input", changed)
        const form = () => { raw = false; view.replaceChildren(render_form({ schema: schema!, t, changed, choose: async key => pick_file(files_for(key, (await listing()).files.map(item => item.path)), t), edit: entry ? value => { void run(() => markdown_dialog(command, `content/${content_target(value, entry.file)}`, t)) } : undefined, upload: file => store_upload(file).catch(error => { status.textContent = error.message; throw error }) }, block)) }
        const xml = () => {
            // Unchanged entries show their source exactly; form edits are turned into XML for review.
            area.value = !dirty && source ? source.xml : to_xml(block); raw = true; view.replaceChildren(area)
        }
        const form_button = button(t("form"), () => {
            if (!raw) return
            try { if (dirty) Object.assign(block, from_xml(area.value)); form() } catch (error) { status.textContent = (error as Error).message }
        })
        const store = async (): Promise<boolean> => {
            if (!raw && !check_required(view, t("required"))) return false
            if (draft) await write_starters(draft.starters, raw ? from_xml(area.value) : block)
            if (draft) await write_starters(draft.starters, raw ? from_xml(area.value) : block)
            await send({ action: "cms_write", ...(entry ? { file: entry.file, entry: entry.index, revision: source!.revision } : {}), ...(raw ? { xml: area.value } : { block }) })
            dirty = false; return true
        }
        const save = button(t("save"), () => { void run(async () => { if (await store()) { await content_list(); status.textContent = t("saved") } }) })
        const preview = button(t("preview"), () => { void run(async () => {
            const value = raw ? from_xml(area.value) : block, id = encodeURIComponent(value.attrs.id ?? "")
            const path = value.tag === "page" ? value.attrs.path : `/${value.tag}s/${id}`
            if (!await store()) return
            const prefix = document.querySelector<HTMLElement>(".desk_site_map")?.dataset.sitePrefix || ""
            const lang = value.attrs.lang, localized = lang && lang !== schema!.languages[0] ? `/${lang}` : ""
            dialog.remove(); await navigate(new URL(prefix + localized + path, location.href), false)
        }) })
        preview.hidden = !["page", "project", "note"].includes(block.tag)
        const remove = button(t("delete"), () => { void sure(t("confirm_delete").replace("{name}", entry!.name || entry!.key)).then(yes => { if (yes) void run(async () => {
            await send({ action: "cms_write", file: entry!.file, entry: entry!.index, revision: source!.revision, remove: true })
            dirty = false; await content_list(); status.textContent = t("saved")
        }) }) })
        remove.hidden = !entry
        const others = entry ? (await listing()).entries.filter(item => item.tag === entry.tag && item.key === entry.key).map(item => item.lang || schema!.languages[0]) : []
        const missing = entry ? schema.languages.filter(lang => !others.includes(lang)) : []
        const translate = picker(t("translate"), missing, lang => { void leave().then(yes => { if (yes) void run(() => edit_entry(undefined, translate_entry(block, entry!.file, lang))); else translate.value = "" }) })
        translate.hidden = !missing.length
        actions.append(button(t("back"), () => { void leave().then(yes => { if (yes) void run(content_list) }) }), form_button, button(t("xml"), () => { if (!raw) xml() }), save, preview, translate, remove)
        body.replaceChildren(actions, view)
        form()
    }

    async function files_list(): Promise<void> {
        const data = await listing(), list = h("ul"), search = h("input"), folder = h("input"), choose = h("input")
        search.type = "search"; search.placeholder = t("search"); search.setAttribute("aria-label", t("search"))
        folder.value = "content/media"; folder.setAttribute("aria-label", t("folder"))
        choose.type = "file"; choose.multiple = true; choose.hidden = true
        choose.addEventListener("change", () => { void run(async () => { for (const file of choose.files ?? []) await store_upload(file, folder.value); await files_list() }) })
        const draw = () => list.replaceChildren(...data.files.filter(file => file.path.toLowerCase().includes(search.value.toLowerCase())).map(file => {
            const item = h("li"); item.append(button(file.path, () => { void run(() => edit_file(file.path)) }), h("small", `${Math.ceil(file.size / 1024)} KB`)); return item
        }))
        search.addEventListener("input", draw); draw()
        body.replaceChildren(folder, button(t("upload"), () => choose.click()), choose, button(t("new_file"), () => {
            void ask_value({ title: t("new_file"), label: t("files"), hint: t("path_hint"), confirm: t("ok"), cancel: t("cancel"), close: t("close"), close_icon, required: t("required"), initial: `${folder.value}/note.md`, validate: value => value.startsWith("content/") ? null : t("path_hint") })
                .then(name => { if (name) void run(() => edit_file(name, true)) })
        }), search, list)
    }

    async function edit_file(path: string, create = false): Promise<void> {
        const source = create ? { revision: "", text: "" } : await send({ action: "file_read", file: path }) as { revision: string, text?: string }
        const actions = h("div"), area = h("textarea")
        actions.className = "cms_actions"; area.className = "cms_source"; area.spellcheck = false; area.setAttribute("aria-label", path)
        area.value = source.text ?? ""; area.addEventListener("input", () => { dirty = true })
        const save = button(t("save"), () => { void run(async () => { await send({ action: "file_write", file: path, revision: source.revision, text: area.value }); dirty = false; await files_list(); status.textContent = t("saved") }) })
        const remove = button(t("delete"), () => { void sure(t("confirm_delete").replace("{name}", path)).then(yes => { if (yes) void run(async () => { await send({ action: "file_write", file: path, revision: source.revision, remove: true }); dirty = false; await files_list(); status.textContent = t("saved") }) }) })
        save.hidden = source.text === undefined; remove.hidden = create
        actions.append(button(t("back"), () => { void leave().then(yes => { if (yes) void run(files_list) }) }), save, remove)
        body.replaceChildren(actions, h("p", path), source.text === undefined ? h("p", t("binary")) : /\.(md|markdown)$/i.test(path) ? markdown_pane(area, t("preview_pane")) : area)
    }

    async function package_list(): Promise<void> {
        const data = await listing(), list = h("ul"), choose = h("input")
        choose.type = "file"; choose.accept = ".zip,.xml"; choose.hidden = true
        choose.addEventListener("change", () => {
            const file = choose.files?.[0]
            if (file) void run(async () => {
                const upload = await upload_file(command, file)
                status.textContent = t("working")
                await send({ action: "package_install", upload, name: file.name })
                schema = undefined; await package_list(); status.textContent = t("saved")
            })
        })
        for (const unit of data.packages) {
            const item = h("li")
            item.append(h("span", `${unit.items.join(", ")}${unit.private ? ` (${t("private")})` : ""}`), h("small", unit.path), button(t("remove"), () => {
                void sure(t("confirm_delete").replace("{name}", unit.items.join(", "))).then(yes => { if (yes) void run(async () => { await send({ action: "package_remove", package: unit.path }); schema = undefined; await package_list(); status.textContent = t("saved") }) })
            }))
            list.append(item)
        }
        body.replaceChildren(h("p", t("trust")), button(t("install"), () => choose.click()), choose, button(t("feature"), () => { void feature_page(data) }), data.packages.length ? list : h("p", t("none")))
    }
    async function feature_page(data: Cms_Listing): Promise<void> {
        const title = await ask_value({ title: t("feature"), label: t("title_label"), hint: t("feature_hint"), confirm: t("ok"), cancel: t("cancel"), close: t("close"), close_icon, required: t("required"), validate: () => null })
        if (!title) return
        await run(async () => {
            schema = await send({ action: "cms_schema" }) as Cms_Schema
            const tag = plugin_tag(title, data.packages.flatMap(unit => unit.items), Object.keys(schema.components))
            const upload = await upload_file(command, zip_blob(Object.entries(starter_files(tag)).map(([name, text]) => ({ name, data: new TextEncoder().encode(text) }))))
            await send({ action: "package_install", upload, name: `${tag}.zip` })
            const draft = new_entry("page", title, schema.languages[0], new Date().toISOString().slice(0, 10), schema.rules.page?.required ?? [], new Set(data.entries.map(entry => entry.key)))
            draft.block.children.push({ tag, attrs: { title }, text: "", children: [] })
            // The busy guard above is released before the editor takes over.
            setTimeout(() => { void run(() => edit_entry(undefined, draft)) })
        })
    }
    async function site_settings(): Promise<void> {
        body.replaceChildren(await settings_view(send, t, { save: t("save"), note: t("settings_note") }, task => { void run(task) }, value => { dirty = value },
            async () => { await site_settings(); status.textContent = t("saved") }))
    }
    const show = { site: site_settings, content: content_list, files: files_list, packages: package_list }
    void run(content_list)
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
export function to_xml(node: Content_Block): string {
    const attrs = Object.entries(node.attrs).map(([key, value]) => ` ${key}="${escape(value)}"`).join("")
    const parts = node.parts ?? [node.text, ...node.children.map((_, index) => index)]
    const inner = parts.map(part => typeof part === "string" ? escape(part) : node.children[part] ? to_xml(node.children[part]) : "").join("")
    return inner ? `<${node.tag}${attrs}>${inner}</${node.tag}>` : `<${node.tag}${attrs}/>`
}
function from_xml(source: string): Content_Block {
    const document = new DOMParser().parseFromString(source, "application/xml")
    if (document.querySelector("parsererror")) throw new Error("The XML cannot be shown as a form; keep editing it as XML")
    const convert = (element: Element): Content_Block => {
        const children: Content_Block[] = [], parts: (string | number)[] = []
        let text = ""
        for (const node of element.childNodes) {
            if (node instanceof Element) { parts.push(children.length); children.push(convert(node)) }
            else if (node.nodeType === 3 || node.nodeType === 4) { parts.push(node.nodeValue ?? ""); text += node.nodeValue ?? "" }
        }
        return { tag: element.tagName, attrs: Object.fromEntries([...element.attributes].map(attr => [attr.name, attr.value])), text, parts, children }
    }
    return convert(document.documentElement)
}
