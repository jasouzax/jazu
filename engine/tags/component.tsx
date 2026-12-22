/* Page sections and print layouts that installed plugins render at build time. Their HTML becomes ordinary page nodes. */
import { jsx, fragment, type child } from "../../shared/vnode/vnode.tsx"
import { raw } from "./page/markup.tsx"
import type { render_ctx } from "./page/context.tsx"
import { ui_text } from "../load/model.ts"
import { select_print } from "./print/model.ts"
import type { Plugin_Node, Render_Helpers } from "../load/extensions.ts"
import type { xml_node } from "../../shared/content/xml.ts"
import { where_of } from "../../shared/content/xml.ts"
import { report_error } from "../../shared/diag.ts"
import { esc_attr } from "../../shared/util.ts"

const plain = (node: xml_node): Plugin_Node => ({ tag: node.tag, attrs: { ...node.attrs }, text: node.text, children: node.children.map(plain) })

function helpers(ctx: render_ctx): Render_Helpers {
    const value: Render_Helpers = {
        escape: input => esc_attr(String(input ?? "")),
        children: node => node.children.map(child => render(child)).join(""),
        lang: ctx.lang,
        page: { path: ctx.page.path, name: ctx.page.name, info: ctx.page.info },
        t: key => ui_text(ctx.model, ctx.lang, key),
    }
    const render = (node: Plugin_Node): string => ctx.model.extensions?.renderers.get(node.tag)?.(node, value)
        ?? `${node.text.trim() ? `<p>${value.escape(node.text.trim())}</p>` : ""}${value.children(node)}`
    return value
}

export function render_component(ctx: render_ctx, node: xml_node): child {
    const extensions = ctx.model.extensions, def = extensions?.components.get(node.tag)
    if (!extensions || !def) return null
    let html = ""
    try {
        const tools = helpers(ctx), render = extensions.renderers.get(node.tag)
        html = String(render ? render(plain(node), tools) : tools.children({ tag: "", attrs: {}, text: "", children: [plain(node)] }))
    } catch (error) { report_error(ctx.model.diag, where_of(node), `component renderer failed: ${(error as Error).message}`); return null }
    const style = extensions.styles.get(def.plugin)
    return <section class={`plugin_component plugin_component_${node.tag}`} data-plugin={def.plugin} data-component={node.tag}>
        {style ? <link rel="stylesheet" href={`/assets/plugins/${style.digest}.css`} /> : null}
        {raw(html)}
    </section>
}

export function render_plugin_print(ctx: render_ctx): child {
    const selected = select_print(ctx.model, ctx.page)
    const layout = selected && (selected.attrs.layout ?? selected.attrs.name)
    const found = layout ? ctx.model.extensions?.prints.get(layout) : undefined
    if (!found || ctx.page.node.attrs.private === "true") return null
    let html = ""
    try {
        html = String(found.render({ attrs: { ...ctx.page.node.attrs }, sections: ctx.page.node.children.map(plain), print: { ...selected!.attrs } }, helpers(ctx)))
    } catch (error) { report_error(ctx.model.diag, where_of(selected!), `print renderer failed: ${(error as Error).message}`); return null }
    return <article class={`plugin_print plugin_print_${layout}`}>{raw(html)}</article>
}
