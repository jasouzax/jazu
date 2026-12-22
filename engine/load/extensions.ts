/*
 * What installed plugins add to the generator: new page components (tags), their build-time renderers and styles, and new print layouts.
 * Declarations are plain XML, so content validates and the CMS builds forms without running plugin code. A plugin's `build` module is
 * trusted code the owner installed; it runs here, on the machine that builds or previews the site, and never reaches the browser.
 */
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { buildSync } from "esbuild"
import type { xml_node } from "../../shared/content/xml.ts"
import { where_of } from "../../shared/content/xml.ts"
import { component_name_ok, parse_fields, type Component_Def, type Extensions } from "../../shared/content/extensions.ts"
import { report_error, type diagnostics } from "../../shared/diag.ts"
import { split_list, sha256 } from "../../shared/util.ts"
import { content_file } from "./resources.ts"

export type Plugin_Node = { tag: string, attrs: Record<string, string>, text: string, children: Plugin_Node[] }
export type Render_Helpers = {
    escape(value: unknown): string
    children(node: Plugin_Node): string
    lang: string
    page: { path: string, name: string, info: string }
    t(key: string): string
}
export type Render_Function = (node: any, helpers: Render_Helpers) => string
export type Site_Extensions = Extensions & {
    renderers: Map<string, Render_Function>
    prints: Map<string, { plugin: string, render: Render_Function }>
    styles: Map<string, { digest: string, file: string }>
    hash: string
}

export function no_extensions(): Site_Extensions {
    return { rules: {}, components: new Map(), top: new Set(), renderers: new Map(), prints: new Map(), styles: new Map(), hash: "" }
}

function load_module(file: string): { code: string, exports: Record<string, unknown> } {
    const code = buildSync({ entryPoints: [file], bundle: true, write: false, format: "cjs", platform: "node", logLevel: "silent" }).outputFiles[0].text
    const module = { exports: {} as Record<string, unknown> }
    new Function("module", "exports", "require", code)(module, module.exports, createRequire(file))
    return { code, exports: module.exports }
}

export function load_extensions(content_dir: string, roots: xml_node[], diag: diagnostics): Site_Extensions {
    const found = no_extensions(), hashed: string[] = [], nested = new Set<string>(), seen = new Set<string>()
    for (const plugin of roots) {
        const id = plugin.attrs.id
        if (plugin.tag !== "plugin" || plugin.attrs.private === "true" || !id || seen.has(id)) continue
        seen.add(id)
        const file = (name: string): string | null => {
            const reference = plugin.attrs[name]
            if (!reference) return null
            const path = content_file(content_dir, reference, plugin.file)
            if (!path) report_error(diag, where_of(plugin), `plugin ${name} must be a file inside content: ${reference}`)
            return path
        }
        const declared: Component_Def[] = []
        for (const node of plugin.children.filter(child => child.tag === "component")) {
            const tag = node.attrs.tag ?? ""
            if (!component_name_ok(tag) || found.components.has(tag)) { report_error(diag, where_of(node), `component tag "${tag}" is invalid, built in or already taken`); continue }
            let fields: Component_Def["fields"] = []
            try { fields = parse_fields(node.attrs.fields) } catch (error) { report_error(diag, where_of(node), (error as Error).message) }
            const def: Component_Def = { tag, plugin: id, label: node.attrs.label || tag, fields, required: split_list(node.attrs.required), children: split_list(node.attrs.children) }
            declared.push(def); found.components.set(tag, def)
            found.rules[tag] = { attrs: fields.map(field => field.name), required: def.required, children: def.children, bools: fields.filter(field => field.type === "bool").map(field => field.name) }
            hashed.push(JSON.stringify(def))
        }
        const style = file("style")
        if (style) {
            const digest = sha256(readFileSync(style))
            found.styles.set(id, { digest, file: style }); hashed.push(digest)
        }
        const build = file("build")
        if (!build) continue
        try {
            const { code, exports } = load_module(build)
            hashed.push(code)
            const render = (exports.render ?? {}) as Record<string, unknown>, prints = (exports.prints ?? {}) as Record<string, unknown>
            for (const def of declared) if (typeof render[def.tag] === "function") found.renderers.set(def.tag, render[def.tag] as Render_Function)
            for (const layout of split_list(plugin.attrs.layouts)) {
                if (typeof prints[layout] !== "function") report_error(diag, where_of(plugin), `plugin build module has no prints.${layout} function`)
                else if (["book", "research", "quotation", "rirekisho"].includes(layout) || found.prints.has(layout)) report_error(diag, where_of(plugin), `print layout "${layout}" is built in or already taken`)
                else found.prints.set(layout, { plugin: id, render: prints[layout] as Render_Function })
            }
        } catch (error) { report_error(diag, where_of(plugin), `plugin build module failed: ${(error as Error).message.slice(0, 2000)}`) }
    }
    for (const def of found.components.values()) for (const child of def.children) nested.add(child)
    for (const tag of found.components.keys()) if (!nested.has(tag)) found.top.add(tag)
    found.hash = hashed.length ? sha256(hashed.join("\0")) : ""
    return found
}
