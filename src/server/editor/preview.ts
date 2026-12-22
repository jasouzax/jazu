/** Render one authenticated draft route using published assets; no compilation, output writes or public cache entries. */
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { page_url, type site_model } from "../../../engine/load/model.ts"
import { render_page, type page_assets } from "../../../engine/tags/page.tsx"
import { build_expertise } from "../../../engine/tags/expertise/model.ts"
import { compile_research_screen } from "../../../engine/style/print.ts"

export function draft_preview(model: site_model, out: string, path: string, lang: string): unknown {
    if (!model.config.languages[lang] || !/^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$/.test(path)) throw new Error("Invalid draft route")
    const requested = model.pages.find(page => page_url(model, page) === path) || model.pages.find(page => page.path === path && page.lang === lang)
    const page = requested || model.pages.find(page => page.path === "/404")
    if (!page) return { missing: true }
    const baseline = join(out, "index.json")
    if (!existsSync(baseline)) throw new Error("Build the website once before previewing drafts")
    const url = page_url(model, page), published = join(out, url.slice(1), "index.json")
    const data = JSON.parse(readFileSync(existsSync(published) ? published : baseline, "utf8"))
    // A page that was never published borrows only the shared styles from the home page, not its page styles.
    // Projects still need the Overview stylesheet, or their editor renders unstyled.
    const styles: { href: string, media: string }[] = existsSync(published) ? data.styles || [] : []
    const overview = compile_research_screen(new Map())
    if (page.path.startsWith("/projects/") && !styles.some(style => style.href === overview.href) && existsSync(join(out, overview.href))) styles.push(overview)
    const themes: page_assets["themes"] = {}
    for (const name of [model.config.default_theme, ...Object.keys(data.theme_styles || {})]) {
        const node = model.themes.find(theme => theme.attrs.name === name)
        themes[name] = { name, css: data.theme_styles?.[name] || "", js: null, fonts: [], colors: ["#111827", "#ffffff"], background: node?.attrs.background || "default", label: node?.attrs.label || name }
    }
    const assets: page_assets = { themes, layout_style: data.layout_style, runtime_page: "", runtime_theme_switch: "", runtime_desk_shell: "", boot_script: "", nav_index: "", page_styles: new Map([[page, styles]]) }
    const rendered = render_page(model, page, assets, { expertise: build_expertise(model, page.lang) })
    // Keep the already compiled shared styles; a private content preview never introduces an asset compilation job.
    return { payload: { ...rendered.json, layout_style: data.layout_style, theme_styles: data.theme_styles } }
}
