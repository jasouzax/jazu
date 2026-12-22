/** Prove that a content change still builds, without writing output or needing the compiled desk programs. */
import { buildSync } from "esbuild"
import { load_config } from "../../../shared/config.ts"
import { new_diagnostics, fail_on_errors } from "../../../shared/diag.ts"

export async function load_model(root: string, overlay: ReadonlyMap<string, string | null>) {
    const [{ load_site }, { synthesize }] = await Promise.all([import("../../../engine/load/model.ts"), import("../../../engine/routes/model.ts")])
    const config = await load_config(root), diag = new_diagnostics()
    const model = load_site(root, config, diag, new Date(), "production", false, overlay)
    synthesize(model); fail_on_errors(diag)
    return model
}

/** Themes, layouts, plugins and every page: what an installed or removed package can break. */
export async function validate_site(root: string, overlay: ReadonlyMap<string, string | null>): Promise<void> {
    const model = await load_model(root, overlay)
    const [{ compile_plugins }, theme, { emit_page_styles }, expertise, { render_page }, { content_file }] = await Promise.all([
        import("../../../engine/tags/plugin.ts"), import("../../../engine/style/theme.ts"), import("../../../engine/style/page.tsx"),
        import("../../../engine/tags/expertise/model.ts"), import("../../../engine/tags/page.tsx"), import("../../../engine/load/resources.ts"),
    ])
    const files = new Map<string, Buffer | string>(), config = model.config
    await compile_plugins(model, files)
    for (const node of model.plugins.filter(node => node.attrs.private === "true")) for (const name of ["client", "server"]) {
        if (!node.attrs[name]) continue
        const source = content_file(model.content_dir, node.attrs[name], node.file)
        if (!source) throw new Error(`Plugin ${node.attrs.id}: ${name} file is missing`)
        buildSync({ entryPoints: [source], bundle: true, write: false, platform: name === "server" ? "node" : "browser", format: "esm", logLevel: "silent" })
    }
    const by_lang = new Map(Object.keys(config.languages).map(lang => [lang, expertise.build_expertise(model, lang)]))
    const scss = expertise.scss_data(by_lang.get(config.default_language) ?? null)
    const layout = theme.compile_inline_layout(model, scss, files)
    const themes: Record<string, Awaited<ReturnType<typeof theme.compile_theme>>> = {}
    for (const node of model.themes.filter(node => node.attrs.name && (config.themes === "all" || config.themes.includes(node.attrs.name)))) {
        if (themes[node.attrs.name]) throw new Error(`Theme ${node.attrs.name} is declared twice`)
        themes[node.attrs.name] = await theme.compile_theme(model, node, scss, files, layout.sources)
    }
    if (!themes[config.default_theme]) throw new Error(`The default theme "${config.default_theme}" must stay installed`)
    const page_styles = emit_page_styles(model, files, scss)
    const assets = { themes, page_styles, runtime_page: "", runtime_theme_switch: "", runtime_desk_shell: "", boot_script: "", nav_index: "" }
    for (const page of model.pages) render_page(model, page, assets, { expertise: by_lang.get(page.lang) ?? null })
    fail_on_errors(model.diag)
}
