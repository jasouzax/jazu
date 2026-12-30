/** Public tool pages are generated from executable routes, never command-name stubs. */
import type { site_model } from "./model.ts"
import { element } from "../tags/objects.ts"
import { tool_accept, tool_text, verified_tools } from "./desk_tools.ts"
import { conversion_catalog as converters, conversion_route as route, media_formats } from "../../shared/conversions.ts"
import { mime_from_name, mime_info_of } from "../../shared/mime.ts"
// This list gates published capabilities; MIME identity belongs to the registry.
export const desk_formats: Record<string, string> = Object.fromEntries([
    "png", "jpeg", "jpg", "webp", "bmp", "avif", "svg", "ico", "pdf", "csv", "json", "tsv", ...media_formats.map(([extension]) => extension),
].map(extension => {
    const mime = mime_from_name(`asset.${extension}`)
    if (!mime) throw new Error(`Missing MIME declaration for Desk format ${extension}`)
    return [extension, mime]
}))
export function expand_desks(model: site_model): void {
    for (const base of model.pages.filter(page => page.path === "/desk")) {
        const add = (slug: string, name: string, mime: string, attrs: Record<string, string> = {}, window_attrs?: Record<string, string>[]) => {
            const path = `/desk/${slug}`
            if (model.pages.some(page => page.lang === base.lang && page.path === path)) return
            const source = base.node, windows = window_attrs ? window_attrs.map(attrs => element("window", attrs, source)) : [element("window", {}, source), element("window", { split: "1", type: mime, view: "true", ...(attrs.editor ? { edit: "true" } : {}) }, source)]
            if (slug === "network") windows.splice(1)
            if (!attrs.environment && slug !== "network") for (const window of windows) window.attrs.files = "true"
            const text = tool_text(base.lang, slug) ?? { name, info: `${name} with local browser tools.` }, noindex = base.noindex || !verified_tools.has(slug)
            const page_icon = mime_info_of(mime)?.icon || (attrs.environment ? "[code]" : "[window]")
            for (const window of windows) {
                window.attrs.name ||= base.lang === "ja" ? window.attrs.split ? "変換結果" : "入力ファイル" : window.attrs.split ? "Result" : "Input files"
                window.attrs.icon ||= window.attrs.split ? page_icon : "[upload]"
            }
            const desk = element("desk", { name: text.name, info: text.info, icon: page_icon, auto: "true", workflow: slug, ...attrs }, source, windows)
            const node = element("page", { path, lang: base.lang, ...text, icon: page_icon, menu: "false", ...(noindex ? { noindex: "true" } : {}) }, source, [desk])
            model.pages.push({ ...base, path, ...text, icon: page_icon, noindex, node, rank: null })
        }
        const japanese = base.lang === "ja"
        add("convert", japanese ? "ファイル変換" : "Convert File", "", {}, [{ folder: "true" }, { folder: "true", split: "1", view: "true" }])
        add("edit", japanese ? "ファイル編集" : "Edit File", "", {}, [{ edit: "true" }])
        add("view", japanese ? "ファイル表示" : "View File", "", {}, [{ view: "true" }])
        add("compare", japanese ? "ファイル比較" : "Compare Files", "", {}, [{ name: japanese ? "変更前" : "Original" }, { split: "1", name: japanese ? "変更後" : "Updated" }])
        for (const [from, source] of Object.entries(desk_formats)) for (const [to, target] of Object.entries(desk_formats)) {
            if (from !== to && source !== target && route(converters, source, target)) add(`${from}-to-${to}`, `${from.toUpperCase()} to ${to.toUpperCase()}`, target, {}, [{ folder: "true", type: source, accept: tool_accept(from, source) }, { split: "1", type: target, view: "true", folder: "true" }])
        }
        add("image-to-pdf", japanese ? "画像をPDFに変換" : "Image to PDF", "application/pdf", {}, [{ folder: "true", type: "image/png", accept: Object.entries(desk_formats).filter(([, mime]) => mime.startsWith("image/")).map(([format, mime]) => tool_accept(format, mime)).join(",") }, { split: "1", type: "application/pdf", view: "true", folder: "true" }])
        for (const [kind, mime] of [["image", "image/png"], ["video", "video/mp4"], ["audio", "audio/mpeg"]]) {
            for (const operation of kind === "image" ? ["compress", "resize", "crop", "rotate", "flip", "editor"] : ["compress", "trimmer", "editor"]) {
                const editor = ["editor", "trimmer"].includes(operation), target = kind === "image" && operation === "compress" ? "image/webp" : mime
                add(`${kind}-${operation}`, `${kind} ${operation}`, target, editor ? { editor: "true" } : {}, [{ type: mime, accept: `${kind}/*` }, { split: "1", type: target, view: "true", ...(editor ? { edit: "true" } : {}) }])
            }
        }
        for (const operation of ["merge", "split", "rotate", "compress"]) {
            const input = { files: "true", type: "application/pdf", accept: tool_accept("pdf", "application/pdf") }, output = { files: "true", split: "1", type: "application/pdf", view: "true" }
            add(`pdf-${operation}`, `PDF ${operation}`, "application/pdf", {}, operation === "merge" ? [input, { files: "true", accept: input.accept }, output] : [input, output])
        }
        add("python", "Python", "", { environment: "python" })
        add("c", "C", "", { environment: "c" })
        add("html", "HTML", "text/html", { environment: "html" })
        add("development", japanese ? "開発環境" : "Development", "", { environment: "project" }, [{ name: japanese ? "コードベース" : "Codebase", folder: "true", edit: "true" }, { name: japanese ? "出力" : "Output", split: "1", view: "true" }])
        add("network", "Network", "", { network: "true" })
    }
}
