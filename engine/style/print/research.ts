/** IEEE A4 conference layout for the research paper: two columns, a running header, page numbers at the right.
 * Static projects default to the paper, including renderers that do not execute JavaScript.
 */
import { research_paper_css } from "../../../shared/research/style.ts"

export function research_print_css(size = "a4"): string {
    const paper = ({ a4: "A4", a5: "A5", letter: "letter", legal: "legal" } as Record<string, string>)[size.toLowerCase()] ?? "A4"
    const margin = paper === "A4" ? "19mm 13mm 43mm 13mm" : "19mm 13mm 25mm 13mm"
    return `
@page { size: ${paper}; margin: ${margin}; @top-right { content: counter(page); font: 8pt/10pt "Times New Roman", Times, "Nimbus Roman", serif; vertical-align: bottom; padding-bottom: 2mm; } }
.site_foot { display: none !important; }
html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])), html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) body {
    height: auto !important; min-height: 0 !important; overflow: visible !important; background: white !important; color: black !important; scroll-snap-type: none !important;
}
html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) body { margin: 0 !important; padding: 0 !important; }
html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) body::before, html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) body::after { display: none !important; }
html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) body > :not(main), html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) body > main > :not(.research_print) { display: none !important; }
html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) body > main:has(.research_print_live) > .research_print:not(.research_print_live) { display: none !important; }
html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) body > main, html:is([data-print-menu="overview"], [data-print-default="overview"]:not([data-print-menu])) .research_print {
    display: block !important; position: static !important; width: auto !important; max-width: none !important;
    height: auto !important; min-height: 0 !important; overflow: visible !important; margin: 0 !important; padding: 0 !important;
}
${research_paper_css}
.research_paper, .research_paper * { color: black !important; background: transparent !important; text-shadow: none !important; box-shadow: none !important; animation: none !important; transition: none !important; }
.research_paper_diagram_box { fill: #f2f2f2 !important; }
.research_math_native { display: none; }
.research_math_svg { display: inline-block; text-indent: 0; }
.research_math_svg svg { max-width: 100%; }
.research_paper { column-count: 2; column-gap: 5.1mm; column-fill: balance; orphans: 2; widows: 2; }
.research_paper_head, .research_paper_wide { column-span: all; }
.research_paper_lead::first-letter { float: none; font-size: inherit; line-height: inherit; padding: 0; }
.research_paper_running { position: fixed; top: -11mm; left: 0; right: 0; margin: 0; padding: 0 0 1.5mm; border-bottom: .4pt solid black; font: bold 8pt/10pt "Times New Roman", Times, "Nimbus Roman", serif; text-indent: 0; text-align: left; }
.research_paper_contents h2 { break-before: auto; }
.research_paper a[href^="http"] { text-decoration: underline; }
`
}
