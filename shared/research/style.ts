/* Paper typography shared by the live (single column) view and the printed IEEE two-column page. */
const indents = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `.research_paper_code li[data-indent="${n}"] > span:last-child { margin-left: ${n * 1.5}em; }`).join("\n")
export const research_paper_css = `
.research_paper { font: 10pt/12pt "Times New Roman", Times, "Nimbus Roman", "Liberation Serif", serif; text-align: justify; hyphens: auto; overflow-wrap: break-word; }
.research_paper p { margin: 0; text-indent: 1em; }
.research_paper a { color: inherit; text-decoration: none; }
.research_paper_head { text-align: center; margin: 0 0 1em; }
.research_paper_head h1 { font: bold 24pt/1.15 "Times New Roman", Times, "Nimbus Roman", "Liberation Serif", serif; margin: 0; }
.research_paper_abstract p, .research_paper_keywords { font-weight: bold; text-indent: 0; margin: 0 0 .5em; }
.research_paper_keywords { margin-bottom: 1em; }
.research_paper_heading { font-weight: normal; margin: 1.2em 0 .6em; font-size: 10pt; line-height: 12pt; break-after: avoid; }
h2.research_paper_heading { text-align: center; font-variant: small-caps; text-transform: none; }
h3.research_paper_heading { font-style: italic; text-align: left; }
h4.research_paper_heading, h5.research_paper_heading, h6.research_paper_heading { font-style: italic; text-align: left; margin: .8em 0 .4em; }
.research_paper_number { margin-right: .5em; }
.research_paper_sc { font-variant: small-caps; }
.research_paper_lead { text-indent: 0; }
.research_paper_lead::first-letter { float: left; font-size: 3.1em; line-height: .82; padding: .03em 3pt 0 0; }
.research_paper_missing { color: #b00020; }
.research_paper_note sub, .research_paper_cite sub { font-size: 7pt; }
.research_paper_equ { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; margin: .6em 0; break-inside: avoid; }
.research_paper_equ_math { grid-column: 2; text-align: center; }
.research_paper_equ_label { grid-column: 3; text-align: right; }
.research_paper_math_error { font-size: 8pt; }
.research_paper_fig { margin: .8em 0; padding: .5em; border: .8pt solid currentColor; text-align: center; break-inside: avoid; }
.research_paper_fig img, .research_paper_diagram { max-width: 100%; height: auto; }
.research_paper_fig figcaption { font-size: 8pt; line-height: 10pt; margin-top: .4em; }
.research_paper_diagram text { font-family: inherit; fill: currentColor; stroke: none; }
.research_paper_diagram_box { fill: #f2f2f2; stroke: currentColor; }
.research_paper_diagram_group { fill: none; stroke: currentColor; }
.research_paper_diagram_edge { font-size: 9px; }
.research_paper_table { margin: .8em 0; break-inside: avoid; overflow-x: auto; }
.research_paper_table table { border-collapse: collapse; width: 100%; font-size: 8pt; line-height: 10pt; text-align: left; }
.research_paper_table caption { padding-bottom: .4em; text-align: center; }
.research_paper_caption_label, .research_paper_caption_name { display: block; font-size: 8pt; line-height: 10pt; }
.research_paper_caption_name { font-variant: small-caps; }
.research_paper_table th, .research_paper_table td { border: .5pt solid currentColor; padding: 2pt 4pt; vertical-align: top; }
.research_paper_table th { font-weight: bold; }
.research_paper_table .research_paper_center { text-align: center; }
.research_paper_table .research_paper_right { text-align: right; }
.research_paper_code { margin: .8em 0; border-top: 1.2pt solid currentColor; border-bottom: 1.2pt solid currentColor; padding-bottom: .3em; break-inside: avoid; }
.research_paper_code figcaption { border-bottom: .5pt solid currentColor; padding: .2em 0; margin-bottom: .3em; text-align: left; }
.research_paper_code ol { list-style: none; margin: 0; padding: 0; text-align: left; }
.research_paper_code li { display: flex; gap: .8em; }
.research_paper_line_number { flex: 0 0 1.6em; text-align: right; }
${indents}
.research_paper_list { margin: .6em 0; }
.research_paper_list_title { text-align: right; text-indent: 0; margin: 0 0 .2em; }
.research_paper ol, .research_paper ul { margin: .3em 0; padding-left: 1.5em; }
.research_paper ol.research_paper_numbered, .research_paper_entries { list-style: none; padding-left: 0; }
.research_paper_numbered ol.research_paper_numbered { padding-left: 1.5em; }
.research_paper_item_number { margin-right: .5em; }
.research_paper_entries { font-size: 9pt; line-height: 11pt; text-align: left; }
.research_paper_entries li { padding-left: 2.4em; text-indent: -2.4em; }
.research_paper_entry_number { display: inline-block; min-width: 2em; margin-right: .4em; text-indent: 0; }
.research_paper_diagram_edge { font-size: 9px; }
`

/** The readable single-column paper and the block editor rows of the Overview map (screen only). */
export const research_screen_css = `
.desk_overview { grid-area: 1 / 2 / -1 / -1; box-sizing: border-box; min-width: 0; min-height: 0; overflow: auto; position: relative; padding: 1rem 1rem 4rem 3.25rem; }
.desk_overview[hidden] { display: none !important; }
.research_view .research_paper { font-size: 1rem; line-height: 1.6; max-width: none; text-align: left; hyphens: manual; }
.research_view .research_paper p { text-indent: 0; margin: 0 0 .6em; }
.research_view .research_paper_head { text-align: left; }
.research_view .research_paper_head h1 { font-size: 1.9em; }
.research_view .research_paper_abstract p, .research_view .research_paper_keywords { font-weight: 600; }
.research_view .research_paper_running { font-size: .8em; opacity: .7; text-align: left; margin: 0 0 .5em; }
.research_view .research_paper_lead::first-letter { float: none; font-size: inherit; padding: 0; }
.research_view .research_paper_equ { grid-template-columns: 1fr auto 1fr; }
.research_view .research_paper_fig, .research_view .research_paper_table, .research_view .research_paper_code { max-width: 100%; }
.research_view .research_paper_diagram { max-width: 100%; height: auto; }
.research_view .research_paper_missing { color: #b00020; }
.research_view_live .research_paper a.research_paper_cite { text-decoration: underline dotted; }
.desk_overview_bar { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin: 0 0 1rem; position: sticky; top: 0; z-index: 2; padding: .25rem 0; background: inherit; }
.desk_overview_bar button { font: inherit; padding: .25em .7em; border: 1px solid currentColor; border-radius: .4em; background: transparent; color: inherit; cursor: pointer; }
.desk_overview_bar button:disabled { opacity: .4; cursor: default; }
.desk_overview_status { margin: 0; font-size: .85em; opacity: .8; }
.desk_overview_row { display: grid; grid-template-columns: 2.25rem minmax(0, 1fr); grid-template-areas: "del block" ". add"; column-gap: .5rem; margin: .5rem 0; position: relative; }
.desk_overview_row > :nth-child(2) { grid-area: block; border: 1px solid color-mix(in srgb, currentColor 35%, transparent); border-radius: .4em; padding: .4em .6em; min-width: 0; }
.desk_overview_row > :nth-child(2):hover, .desk_overview_row > :nth-child(2):focus-visible { border-color: currentColor; }
.desk_overview_row[data-tag="point"] > :nth-child(2) { margin: 0; }
.desk_overview_delete { grid-area: del; margin-left: -3rem; width: 2.25rem; height: 2.25rem; align-self: start; border: 1px solid color-mix(in srgb, currentColor 35%, transparent); border-radius: 50%; background: transparent; color: inherit; cursor: pointer; font-size: 1.1rem; }
.desk_overview_add { grid-area: add; justify-self: center; width: 2rem; height: 1.4rem; line-height: 1; margin-top: .25rem; border: 1px dashed color-mix(in srgb, currentColor 45%, transparent); border-radius: .7rem; background: transparent; color: inherit; cursor: pointer; }
.desk_overview_choose { grid-column: 2; display: flex; flex-wrap: wrap; gap: .4rem; padding: .4rem 0; }
.desk_overview_kind { font: inherit; padding: .2em .6em; border: 1px solid currentColor; border-radius: .4em; background: transparent; color: inherit; cursor: pointer; }
.desk_overview_form { grid-area: block; display: flex; flex-direction: column; gap: .4rem; }
.desk_overview_form textarea, .desk_overview_form input { width: 100%; box-sizing: border-box; font: .85rem/1.4 ui-monospace, Menlo, Consolas, monospace; padding: .4rem; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: .3rem; }
.desk_overview_form button { align-self: flex-start; font: inherit; padding: .2em .8em; border: 1px solid currentColor; border-radius: .4em; background: transparent; color: inherit; cursor: pointer; }
.desk_overview_error { margin: 0; color: #b00020; }
.desk_overview button:focus-visible, .desk_overview [tabindex]:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
@media print { .desk_overview_bar, .desk_overview_delete, .desk_overview_add, .desk_overview_choose, .desk_overview_form { display: none !important; } }
`
