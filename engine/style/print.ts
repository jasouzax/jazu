/* Compile selected print styles and fonts through theme adapters, always guarded by print media. */
import type { site_model } from "../load/model.ts"
import type { xml_node } from "../../shared/content/xml.ts"
import { child_nodes } from "../../shared/content/xml.ts"
import { compile_scss, emit_font_to_map, rewrite_urls, type output_files } from "./theme.ts"
import { short_hash } from "../../shared/util.ts"
import type { page_style } from "./page.tsx"
import { research_print_css } from "./print/research.ts"
import { research_paper_css, research_screen_css } from "../../shared/research/style.ts"
import { book_print_css } from "./print/book.ts"
import { quotation_print_css } from "./print/quotation.ts"
import { plugin_print_css } from "./print/plugin.ts"

export function compile_print(model: site_model, node: xml_node, files: output_files, data_scss = ""): page_style {
    const name = `print-${short_hash(JSON.stringify([node.attrs, node.file]))}`, parts: string[] = []
    if ((node.attrs.layout ?? node.attrs.name) === "research") parts.push(research_print_css(node.attrs.size))
    if ((node.attrs.layout ?? node.attrs.name) === "book") parts.push(book_print_css(node.attrs.size))
    if ((node.attrs.layout ?? node.attrs.name) === "quotation") parts.push(quotation_print_css(node.attrs.size))
    if (model.extensions?.prints.has(node.attrs.layout ?? node.attrs.name)) parts.push(plugin_print_css(node.attrs.size))
    for (const style of child_nodes(node, "style")) {
        const { css, base_dir } = compile_scss(model, node, style, data_scss)
        parts.push(rewrite_urls(css, base_dir, name, files, model))
    }
    for (const font of child_nodes(node, "font")) parts.push(emit_font_to_map(model, font, name, files, `/assets/themes/${name}`).css)
    const css = `@media print{${parts.join("\n")}}`
    const path = `assets/pages/${name}.${short_hash(css)}.css`
    files.set(path, css)
    return { href: `/${path}`, media: "print" }
}

/** The Overview map's readable paper and block-editor styles: screen only, shared by every page that prints the research layout. */
export function compile_research_screen(files: output_files): page_style {
    const css = `@media screen{${research_paper_css}${research_screen_css}}`
    const path = `assets/pages/research-screen.${short_hash(css)}.css`
    files.set(path, css)
    return { href: `/${path}`, media: "screen" }
}
