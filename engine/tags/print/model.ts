import type { page, site_model } from "../../load/model.ts"
import type { xml_node } from "../../../shared/content/xml.ts"
import { element } from "../objects.ts"

/** A page's declared print, or for a project page the layout that prints its Overview menu. */
export function select_print(model: site_model, page: page): xml_node | undefined {
    if (!page.node.attrs.print && /^\/(?:projects|notes)\//.test(page.path) && page.node.attrs.id && page.node.attrs.private !== "true") return select_menu_print(model, page.lang, "overview")
    const candidates = model.prints.filter(node => node.attrs.name === page.node.attrs.print)
    const score = (node: xml_node): number => Math.max(-1, ...(node.attrs.lang ?? "*").split(",").map(value => {
        const lang = value.trim()
        return lang === page.lang ? 1000 : lang === "*" ? 0 : lang.endsWith("*") && page.lang.startsWith(lang.slice(0, -1)) ? lang.length : -1
    }))
    return candidates.filter(node => score(node) >= 0).sort((a, b) => score(b) - score(a))[0]
}

export function print_hero(model: site_model, page: page): xml_node | undefined {
    const home = model.pages.find(item => item.path === "/" && item.lang === page.lang)
        ?? model.pages.find(item => item.path === "/" && item.lang === model.config.default_language)
    return home?.node.children.find(node => node.tag === "hero")
}

export function print_person(model: site_model, page: page): xml_node {
    const hero = print_hero(model, page)
    const attrs: Record<string, string> = { name: hero?.attrs.name ?? "", photo: "" }
    for (const item of hero?.children ?? []) {
        if (item.tag !== "item" || item.attrs.print !== "true") continue
        const field = item.attrs.link?.startsWith("mailto:") ? "email" : item.attrs.link?.startsWith("tel:") ? "phone" : item.attrs.icon === "[location]" ? "address" : ""
        if (field) attrs[field] = item.attrs.text ?? ""
    }
    return element("resume", attrs, hero ?? page.node)
}

/** The print layout declared for a menu (`<print print="overview" .../>`), chosen by exact, then wildcard, language. */
export function select_menu_print(model: site_model, lang: string, menu: string): xml_node | undefined {
    const score = (node: xml_node): number => Math.max(-1, ...(node.attrs.lang ?? "*").split(",").map(value => {
        const code = value.trim()
        return code === lang ? 1000 : code === "*" ? 0 : code.endsWith("*") && lang.startsWith(code.slice(0, -1)) ? code.length : -1
    }))
    return model.prints.filter(node => node.attrs.print === menu && score(node) >= 0).sort((a, b) => score(b) - score(a))[0]
}
