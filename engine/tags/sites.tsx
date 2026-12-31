import { jsx, fragment, type child } from "../../shared/vnode/vnode.tsx"
import type { xml_node } from "../../shared/content/xml.ts"
import type { render_ctx } from "./page/context.tsx"
import { render_research_view } from "./print/research.tsx"
import { note_id } from "./note.tsx"
import { page_url, ui_text } from "../load/model.ts"

export function site_desk(ctx: render_ctx, authored?: xml_node): xml_node {
    const text = (key: string) => ui_text(ctx.model, ctx.lang, `site_${key}`)
    const node = (tag: string, attrs: Record<string, string>, children: xml_node[] = []): xml_node => ({ tag, attrs, children, text: "", line: 0, file: ctx.page.node.file, parent: null })
    const order = ["/", "/privacy", "/sitemap", "/desk", "/server", "/work", "/events", "/notes", "/projects"]
    const pages = ctx.model.pages.filter(page => page.lang === ctx.lang && !["/people", "/404"].includes(page.path)).sort((a, b) => {
        const rank = (path: string) => order.includes(path) ? order.indexOf(path) : order.length
        return rank(a.path) - rank(b.path) || a.path.localeCompare(b.path)
    })
    const by_path = new Map(pages.map(page => [page.path, node("entry", { id: `site:${page.path}`, name: page.name, link: page_url(ctx.model, page), icon: page.icon || "[file]", info: page.info })]))
    const entries: xml_node[] = []
    for (const page of pages) {
        const parent = pages.filter(candidate => candidate.path !== "/" && candidate.path !== page.path && page.path.startsWith(candidate.path + "/")).sort((a, b) => b.path.length - a.path.length)[0]
        const entry = by_path.get(page.path)!
        if (parent) by_path.get(parent.path)!.children.push(entry)
        else entries.push(entry)
    }
    const sites = node("menu", { name: text("menu"), path: "site:pages", icon: "[home]" }, entries)
    const existing = authored?.children || []
    if (authored?.attrs.network === "true") sites.children.push(node("map", { kind: "computes" }))
    const menus = existing.filter(item => item.tag === "menu" && !item.attrs.path?.startsWith("im:") && item.attrs.path !== "server:sessions").map(menu => ({ ...menu, attrs: { ...menu.attrs } }))
    if (/^\/(?:projects|notes)\//.test(ctx.page.path) && !menus.some(menu => menu.attrs.path === "desk:overview")) menus.unshift(node("menu", { name: text("overview"), path: "desk:overview", icon: "[file]" }, [node("entry", { name: ctx.page.name, info: ctx.page.info }), node("map", { kind: "overview" })]))
    for (const menu of menus) { const key = menu.attrs.path === "desk:overview" ? "overview" : menu.attrs.path?.startsWith("file:") ? "files" : /\/_\/log$/.test(menu.attrs.path || "") ? "versions" : ""; if (key) menu.attrs = { ...menu.attrs, name: text(key) } }
    const rooms = node("menu", { name: text("rooms"), path: `im:${ctx.model.config.owner.email}`, icon: "[contact]" })
    const sessions = node("menu", { name: text("sessions"), path: "server:sessions", icon: "[window]" })
    const resources = existing.filter(item => item.tag !== "menu")
    if (authored && !resources.some(item => ["window", "scene"].includes(item.tag)) && !ctx.model.objects.some(node => node.tag === "note" && `/notes/${note_id(node)}` === ctx.page.path && (node.attrs.lang || ctx.model.config.default_language) === ctx.lang && node.children.some(child => child.tag === "research"))) resources.push(node("window", {}))
    return node("desk", { ...authored?.attrs, name: authored?.attrs.name || ctx.page.name, icon: authored?.attrs.icon || ctx.page.icon, "site-map": "true" }, [sites, ...menus, rooms, sessions, ...resources])
}

export function site_map(ctx: render_ctx, content: child): child {
    const outline = ctx.page.path.startsWith("/projects/") || ctx.page.path.startsWith("/notes/") && ctx.model.objects.some(node => node.tag === "note" && node.children.some(child => child.tag === "research") && `/notes/${note_id(node)}` === ctx.page.path && (node.attrs.lang || ctx.model.config.default_language) === ctx.lang) ? render_research_view(ctx) : null
    return <section data-site-outline={outline ? "" : undefined} class="desk_site_map" data-site-path={ctx.page.path} data-site-lang={ctx.lang} data-site-prefix={ctx.lang === ctx.model.config.default_language ? "" : `/${ctx.lang}`} aria-label={ctx.page.name}>
        {outline || (Array.isArray(content) && !content.length ? <article class="landing article"><div class="landing_panel"><h1>{ctx.page.name}</h1><p>{ctx.page.info}</p></div></article> : content)}
    </section>
}
