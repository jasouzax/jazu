/** Pre-rendered vector formulas for paged renderers without MathML layout. Browser editing keeps Temml. */
import { mathjax } from "@mathjax/src/js/mathjax.js"
import { TeX } from "@mathjax/src/js/input/tex.js"
import { SVG } from "@mathjax/src/js/output/svg.js"
import { liteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js"
import { RegisterHTMLHandler } from "@mathjax/src/js/handlers/html.js"
import { MathJaxTexFont } from "@mathjax/mathjax-tex-font/js/svg.js"
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js"
import "@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js"
import { math_nodes, markup_nodes } from "../../../shared/research/math.ts"
import type { child } from "../../../shared/vnode/vnode.tsx"

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
const document = mathjax.document("", { InputJax: new TeX({ packages: ["base", "ams", "newcommand"] }), OutputJax: new SVG({ fontCache: "none", fontData: MathJaxTexFont }) })
const cache = new Map<string, child[]>()
export function print_math(source: string, display: boolean): child[] {
    const key = JSON.stringify([source, display]), previous = cache.get(key)
    if (previous) return previous
    const native = math_nodes(source, display)
    try {
        const markup = adaptor.outerHTML(document.convert(source, { display }))
        const svg = markup_nodes(markup.slice(markup.indexOf("<svg"), markup.lastIndexOf("</svg>") + 6))
        const result: child[] = [
            { tag: "span", attrs: { class: "research_math_native" }, children: native },
            { tag: "span", attrs: { class: "research_math_svg", role: "img", "aria-label": source }, children: svg },
        ]
        cache.set(key, result)
        return result
    } catch { return native }
}
