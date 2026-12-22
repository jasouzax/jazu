/** Render one authenticated draft route using published assets; no compilation, output writes or public cache entries. */
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { page_url, type site_model } from "../../../engine/load/model.ts"
import { render_page, type page_assets } from "../../../engine/tags/page.tsx"
import { build_expertise, scss_data } from "../../../engine/tags/expertise/model.ts"
import { emit_page_styles } from "../../../engine/style/page.tsx"

export function draft_preview(model: site_model, out: string, path: string, lang: string): unknown {
    if (!model.config.languages[lang] || !/^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$/.test(path)) throw new Error("Invalid draft route")
    const requested = model.pages.find(page => page_url(model, page) === path) || model.pages.find(page => page.path === path && page.lang === lang)
    const page = requested || model.pages.find(page => page.path === "/404")
    if (!page) return { missing: true }
    const baseline = join(out, "index.json")
    if (!existsSync(baseline)) throw new Error("Build the website once before previewing drafts")
    const url = page_url(model, page), published = join(out, url.slice(1), "index.json")
    const data = JSON.parse(readFileSync(existsSync(published) ? published : baseline, "utf8"))
    // A page that was never published borrows only the shared styles from the home page. Its own page styles (the research
    // screen and print layouts, print menus) are named by content hash, so link the ones the build already published.
    const styles: { href: string, media: string }[] = existsSync(published) ? data.styles || [] : published_styles(model, out, page)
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

/** The page's stylesheets, resolved in memory: nothing is written, and a file the build never published is left out. */
function published_styles(model: site_model, out: string, page: site_model["pages"][number]): { href: string, media: string }[] {
    const scss = scss_data(build_expertise(model, model.config.default_language))
    const styles = emit_page_styles({ ...model, pages: [page] }, new Map(), scss).get(page) ?? []
    return styles.filter(style => existsSync(join(out, style.href)))
}
