/* A form over one content entry, generated from the tag vocabulary so every built-in and plugin tag is editable. */
import { field_text, tag_text } from "./cms_fields.ts"
import type { Content_Block } from "../../shared/content/editor.ts"

export type Cms_Schema = {
    rules: Record<string, { attrs: string[], required: string[], children: string[], bools: string[] }>
    components: Record<string, { label: string, fields: { name: string, type: string }[] }>
    roots: string[]
    languages: string[]
}
export type Form_Host = { schema: Cms_Schema, t(key: string): string, changed(): void, upload(file: File): Promise<string>, edit?(value: string): void, choose(key: string): Promise<string | null> }

const file_attrs = new Set(["media", "poster", "image", "profile", "cover", "photo", "audio", "src"])
const long_attrs = new Set(["info", "description", "data"])
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => { const node = document.createElement(tag); node.textContent = text; return node }
export const button = (label: string, run: () => void) => { const node = h("button", label); node.type = "button"; node.addEventListener("click", run); return node }

export function render_form(host: Form_Host, block: Content_Block): HTMLElement {
    const root = h("div")
    const open = new WeakSet<Content_Block>([block])
    const draw = () => root.replaceChildren(node_view(block, null, false))
    const change = () => { host.changed(); draw() }

    function remove_child(parent: Content_Block, index: number): void {
        parent.children.splice(index, 1)
        if (parent.parts) parent.parts = parent.parts.filter(part => part !== index).map(part => typeof part === "number" && part > index ? part - 1 : part)
        change()
    }
    function field(node: Content_Block, key: string, type: string): HTMLElement {
        const info = field_text(key, document.documentElement.lang.startsWith("ja"))
        const label = h("label"), name = h("span", info.label)
        label.append(name); label.title = key
        if (type === "bool") {
            const input = h("input"); input.type = "checkbox"; input.checked = node.attrs[key] === "true"
            input.addEventListener("change", () => { node.attrs[key] = String(input.checked); host.changed() })
            label.append(input); return label
        }
        const input = type === "long" ? h("textarea") : h("input")
        const value = node.attrs[key] ?? ""
        // Native pickers only when they can hold the authored value without losing it.
        if (input instanceof HTMLInputElement && key === "date" && /^(\d{4}-\d{2}-\d{2})?$/.test(value)) input.type = "date"
        const choices = key === "lang" ? [...new Set([...host.schema.languages, value])] : undefined
        const control = choices ? h("select") : input
        if (choices) control.append(...choices.map(item => new Option(item || "—", item)))
        control.value = value
        control.addEventListener("input", () => { node.attrs[key] = control.value; host.changed(); control.removeAttribute("aria-invalid"); error.textContent = "" })
        const error = h("small"); error.className = "cms_error"; error.setAttribute("role", "alert")
        label.append(control)
        if (host.schema.rules[node.tag]?.required.includes(key)) { control.setAttribute("required", ""); name.textContent += " *" }
        if (type === "file") {
            const picker = h("input"); picker.type = "file"; picker.hidden = true
            picker.addEventListener("change", () => {
                const file = picker.files?.[0]
                if (file) void host.upload(file).then(path => { input.value = node.attrs[key] = path; host.changed() }).catch(() => { picker.value = "" })
            })
            label.append(button(host.t("upload"), () => picker.click()), picker)
            label.append(button(host.t("choose"), () => { void host.choose(key).then(path => { if (path !== null) { control.value = path; control.dispatchEvent(new Event("input")) } }) }))
        }
        if (host.edit && /\.md$/i.test(value) && !/^[a-z][a-z0-9+.-]*:/i.test(value)) label.append(button(host.t("edit_text"), () => host.edit!(control.value)))
        if (info.help) { const help = h("small", info.help); help.className = "cms_help"; label.append(help) }
        label.append(error)
        return label
    }
    function node_view(node: Content_Block, parent: { node: Content_Block, index: number } | null, markup: boolean): HTMLElement {
        // Research blocks and hero reading markup reuse tag names with other rules, so their vocabulary is left as authored.
        const rule = markup ? undefined : host.schema.rules[node.tag], component = markup ? undefined : host.schema.components[node.tag]
        const box = h("details"), summary = h("summary", `${component?.label ?? tag_text(node.tag, document.documentElement.lang.startsWith("ja"))} ${node.attrs.name || node.attrs.id || node.attrs.path || ""}`)
        box.className = "cms_node"; box.open = open.has(node); box.append(summary)
        box.addEventListener("toggle", () => { if (box.open) open.add(node); else open.delete(node) })
        const type_of = (key: string) => component?.fields.find(item => item.name === key)?.type
            ?? (rule?.bools.includes(key) ? "bool" : file_attrs.has(key) ? "file" : long_attrs.has(key) ? "long" : "text")
        const shown = [...new Set([...(rule?.required ?? []), ...(component?.fields.map(item => item.name) ?? []), ...Object.keys(node.attrs)])]
        for (const key of shown) {
            const row = field(node, key, type_of(key))
            if (!rule?.required.includes(key)) row.append(button("×", () => { delete node.attrs[key]; if (component?.fields.some(item => item.name === key)) host.changed(); else change() }))
            box.append(row)
        }
        const unused = (rule?.attrs ?? []).filter(key => !shown.includes(key))
        if (unused.length) box.append(picker(host.t("add_attribute"), unused, key => { node.attrs[key] = rule!.bools.includes(key) ? "true" : ""; change() }, key => field_text(key, document.documentElement.lang.startsWith("ja")).label))
        const mixed = node.children.length > 0 && (node.parts ?? [node.text]).some(part => typeof part === "string" && part.trim())
        if (mixed) box.append(h("p", host.t("mixed")))
        else if (!node.children.length) {
            const label = h("label"), input = h("textarea")
            label.append(h("span", host.t("text")), input); input.value = node.text
            input.addEventListener("input", () => { node.text = input.value; node.parts = input.value ? [input.value] : []; host.changed() })
            box.append(label)
        }
        const inner_markup = markup || node.tag === "research"
        node.children.forEach((child, index) => box.append(node_view(child, { node, index }, inner_markup || node.tag === "hero" && !rule?.children.includes(child.tag))))
        if (rule?.children.length) box.append(picker(host.t("add_child"), rule.children, tag => {
            const child: Content_Block = { tag, attrs: {}, text: "", children: [] }
            node.parts?.push(node.children.length); node.children.push(child); open.add(child); change()
        }, tag => host.schema.components[tag]?.label ?? tag_text(tag, document.documentElement.lang.startsWith("ja"))))
        if (parent) {
            const actions = h("div"); actions.className = "cms_actions"
            actions.append(
                button(host.t("move_up"), () => { const list = parent.node.children; if (parent.index > 0) { [list[parent.index - 1], list[parent.index]] = [list[parent.index], list[parent.index - 1]]; change() } }),
                button(host.t("remove"), () => remove_child(parent.node, parent.index)))
            box.append(actions)
        }
        return box
    }
    draw()
    return root
}

export function picker(label: string, values: string[], pick: (value: string) => void, text: (value: string) => string = value => value): HTMLSelectElement {
    const select = h("select")
    select.setAttribute("aria-label", label)
    select.append(new Option(label, ""), ...values.map(value => new Option(text(value), value)))
    select.addEventListener("change", () => { if (select.value) pick(select.value) })
    return select
}
