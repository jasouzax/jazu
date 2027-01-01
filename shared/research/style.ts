/* Paper typography shared by the live (single column) view and the printed IEEE two-column page. */
const indents = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `.research_paper_code li[data-indent="${n}"] > span:last-child { margin-left: ${n * 1.5}em; }`).join("\n")
export const research_paper_css = `
.research_paper { font: 10pt/12pt "Times New Roman", Times, "Nimbus Roman", "Liberation Serif", serif; text-align: justify; hyphens: auto; overflow-wrap: break-word; }
.research_paper p { margin: 0; text-indent: 1em; }
.research_paper_quote { margin: .75em 1.5em; padding-inline-start: .8em; border-inline-start: 2px solid currentColor; break-inside: avoid; }
.research_paper a { color: inherit; text-decoration: none; }
.research_paper_head { text-align: center; margin: 0 0 1em; }
.research_paper_head h1 { font: bold 24pt/1.15 "Times New Roman", Times, "Nimbus Roman", "Liberation Serif", serif; margin: 0; }
.research_paper_authors { font-size: 11pt; margin: .6em 0 0; }
.research_paper p.research_paper_authors { text-indent: 0; display:flex; flex-wrap:wrap; justify-content:center; gap:1em 2em; }
.research_paper_author { display:flex; flex-direction:column; text-align:center; }
.research_window_text { white-space:pre-wrap; border:1px solid currentColor; padding:.75em; margin:0; }
.research_paper_code li > span:last-child { white-space:pre-wrap; }
@media screen {
.research_window_slot { min-width:0; }
.research_window_slot > .desk_wbox { position:relative!important; display:flex!important; flex-direction:column; grid-area:auto!important; min-height:16rem; width:100%; height:auto; margin:1em 0; }
.research_window_slot > .desk_wbox[data-overview-head="false"] > .desk_wbox_head { display:none!important; }
.research_window_block[data-window-mounted] > .research_window_fallback { display:none; }
.research_window_block:not([data-window-mounted]) > .research_window_slot { display:none; }
}
@media print { .research_window_slot { display:none!important; } }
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
.desk_overview { grid-area: 1 / 2 / -1 / -1; box-sizing: border-box; min-width: 0; min-height: 0; overflow: auto; position: relative; isolation: isolate; padding: 0 1.25rem 4rem; --rv-offset: 0px; }
/* Overview owns these controls; the site's persistent footer owns their placement. */
.desk_overview_tools[hidden] { display: none !important; }
.desk_overview_tools > .desk_overview_edit { padding: .3em .7rem; border: 0; background: none; }
.desk_overview_tools > .desk_overview_edit { font: inherit; color: inherit; text-transform: uppercase; cursor: pointer; }
.desk_overview_edit { transition: opacity .25s; }
.desk_overview_edit[data-state="checking"] { opacity: .3; cursor: wait; }
.desk_overview_edit[data-state="unavailable"] { opacity: 0; pointer-events: none; }
.desk_overview > .research_view { padding-top: 0; }
.desk_overview[hidden] { display: none !important; }
body:not(:has(#head_menu[open])) .desk > .desk_overview { grid-column: 1 / -1; }
.desk:has(> .desk_overview:not([hidden])) > .desk_side { grid-column: 1; }
@media (orientation: portrait) { .desk > .desk_overview { grid-column: 1 / -1; } }
.desk_overview > .research_view { box-sizing: border-box; min-height: 100%; padding: .75rem clamp(.5rem, 3vw, 2.5rem) 3rem; }
.research_view, .desk_overview, .desk_overview_tools { --rv-line: var(--line-soft, color-mix(in srgb, currentColor 30%, transparent)); --rv-card: color-mix(in srgb, var(--surface, Canvas) 90%, transparent); --rv-accent: var(--accent, LinkText); --rv-focus: var(--focus, Highlight); }
.research_view .research_paper { font: inherit; color: inherit; line-height: 1.55; text-align: left; hyphens: manual; display: grid; gap: .75rem; max-width: 76rem; }
.research_view .research_paper * { font-family: inherit; }
.research_view .research_paper p { text-indent: 0; margin: 0; }
.research_view .research_paper a { color: var(--rv-accent); text-decoration: underline dotted; text-underline-offset: .15em; }
.research_view .research_paper_head { margin: 0; text-align: left; }
.research_view .research_paper_head h1 { font-size: 1.6em; line-height: 1.2; font-weight: 700; margin: 0; }
.research_view .research_paper_body { display: grid; gap: .75rem; }
.research_view [data-sync] { border: 0; border-radius: 0; background: transparent; padding: .4rem .7rem; min-width: 0; }
.desk_overview[data-editing="true"][data-preview="false"] .research_view [data-block] { border: 1px solid var(--rv-line); background: transparent; }
.research_view [data-sync]:focus-visible { outline: 2px solid var(--rv-focus); outline-offset: 2px; }
.research_view .research_paper_section { --rv-tone: var(--accent, LinkText); display: grid; grid-template-columns: minmax(0, 1fr); gap: .5rem; border: 0; padding: 0 0 .2rem .6rem; }
.research_view .research_paper_section[data-depth="2"], .research_view .research_paper_section[data-depth="4"], .research_view .research_paper_section[data-depth="6"] { --rv-tone: var(--accent-2, var(--accent, LinkText)); }
.research_view .research_paper_heading { font-size: 1.1em; font-weight: 700; font-style: normal; font-variant: normal; text-align: left; margin: 0; line-height: 1.3; }
.research_view h3.research_paper_heading { font-size: 1.02em; }
.research_view h4.research_paper_heading, .research_view h5.research_paper_heading, .research_view h6.research_paper_heading { font-size: 1em; margin: 0; }
.research_view .research_paper_section > [data-sync].research_paper_heading { border: 0; padding: .1rem .2rem; }
.research_view .research_paper_number { display: inline; min-width: 0; padding: 0; margin-right: .55em; border: 0; color: var(--rv-tone, var(--rv-accent)); font-size: 1em; font-weight: 800; }
.research_view .research_paper_abstract, .research_view .research_paper_keywords { font-weight: 600; }
.research_view .research_paper_abstract p { font-weight: 600; }
.research_view .research_paper_running { font-size: .8em; opacity: .75; margin: 0; }
.research_view .research_paper_lead::first-letter { float: none; font-size: inherit; padding: 0; }
.research_view .research_paper_equ { grid-template-columns: 1fr auto 1fr; }
.research_view .research_paper_fig, .research_view .research_paper_table, .research_view .research_paper_code, .research_view .research_paper_list { max-width: 100%; margin: 0; }
.research_view .research_paper_fig { text-align: center; }
.research_view .research_paper_diagram { max-width: 100%; height: auto; }
.research_view .research_paper_sc { font-variant: small-caps; }
.research_view .research_paper_missing { color: #ff6b6b; }
.research_view .research_paper_entries { font-size: 1em; line-height: 1.5; }
.research_view .research_paper_entries li { display: block; margin: .25rem 0; }
.research_view .is_active { outline: none; }
.research_view [data-block]:focus-visible { outline: 2px dashed currentColor; outline-offset: 3px; }
.desk_side_item[data-point] > .desk_side_item_box > .desk_side_item_body { display: block; min-width: 0; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: .85em; opacity: .75; }
.desk_side_item[data-point].is_active > .desk_side_item_box > .desk_side_item_head { background: color-mix(in srgb, var(--solid, Highlight) 28%, transparent); box-shadow: inset 3px 0 0 var(--accent, LinkText); }
.desk_side_item[data-point].is_active > .desk_side_item_box > .desk_side_item_body { opacity: 1; }
.desk_overview { --rv-step: 2.15rem; --rv-run-h: 1.85rem; --rv-sticky-bg: var(--panel, Canvas); }
.research_view .research_paper:has(> .research_paper_running) { --rv-run: var(--rv-run-h); }
.research_view .research_paper > .research_paper_running { position: sticky; top: var(--rv-offset, 0px); z-index: 40; box-sizing: border-box; height: var(--rv-run-h); display: flex; align-items: center; margin: 0; padding: 0 .7rem; border: 0; border-bottom: 1px solid var(--rv-line); border-radius: 0; background: var(--rv-sticky-bg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 1; font-size: .8em; }
.research_view .research_paper_section > .research_paper_heading, .research_view .research_paper_section > .desk_overview_row[data-tag="point"] { position: sticky; z-index: 30; box-sizing: border-box; margin: 0 0 0 -.6rem; padding-inline: .6rem .9rem; background: var(--rv-sticky-bg); border-bottom: 1px solid var(--rv-line); }
.research_view .research_paper_section > .research_paper_heading { height: var(--rv-step); display: flex; align-items: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-radius: 0; }
.research_view .research_paper_section > .research_paper_heading > span:last-child { overflow: hidden; text-overflow: ellipsis; }
.research_view .research_paper_section > .desk_overview_row[data-tag="point"] { min-height: var(--rv-step); align-items: center; }
.research_view .research_paper_section[data-depth="1"] > .research_paper_heading, .research_view .research_paper_section[data-depth="1"] > .desk_overview_row[data-tag="point"] { top: calc(var(--rv-offset, 0px) + var(--rv-run, 0px) + 0 * var(--rv-step)); z-index: 39; }
.research_view .research_paper_section[data-depth="2"] > .research_paper_heading, .research_view .research_paper_section[data-depth="2"] > .desk_overview_row[data-tag="point"] { top: calc(var(--rv-offset, 0px) + var(--rv-run, 0px) + 1 * var(--rv-step)); z-index: 38; }
.research_view .research_paper_section[data-depth="3"] > .research_paper_heading, .research_view .research_paper_section[data-depth="3"] > .desk_overview_row[data-tag="point"] { top: calc(var(--rv-offset, 0px) + var(--rv-run, 0px) + 2 * var(--rv-step)); z-index: 37; }
.research_view .research_paper_section[data-depth="4"] > .research_paper_heading, .research_view .research_paper_section[data-depth="4"] > .desk_overview_row[data-tag="point"] { top: calc(var(--rv-offset, 0px) + var(--rv-run, 0px) + 3 * var(--rv-step)); z-index: 36; }
.research_view .research_paper_section[data-depth="5"] > .research_paper_heading, .research_view .research_paper_section[data-depth="5"] > .desk_overview_row[data-tag="point"] { top: calc(var(--rv-offset, 0px) + var(--rv-run, 0px) + 4 * var(--rv-step)); z-index: 35; }
.research_view .research_paper_section[data-depth="6"] > .research_paper_heading, .research_view .research_paper_section[data-depth="6"] > .desk_overview_row[data-tag="point"] { top: calc(var(--rv-offset, 0px) + var(--rv-run, 0px) + 5 * var(--rv-step)); z-index: 34; }

.research_view .research_paper:has(> .desk_overview_row[data-tag="header"]) { --rv-run: var(--rv-run-h); }
.research_view .research_paper > .desk_overview_row[data-tag="header"] { position: sticky; top: var(--rv-offset, 0px); z-index: 40; background: var(--rv-sticky-bg); }
.research_view .research_paper > .desk_overview_row[data-tag="header"]:not(.is_editing) { height: var(--rv-run-h); margin: 0; }
.research_view .desk_overview_row[data-tag="header"]:not(.is_editing) > .research_paper_running { box-sizing: border-box; height: 100%; display: flex; align-items: center; padding: 0 .7rem; overflow: hidden; white-space: nowrap; }
.research_view .research_paper_section > .desk_overview_row[data-tag="point"]:not(.is_editing) { height: var(--rv-step); }
.research_view .desk_overview_row[data-tag="point"]:not(.is_editing) > .research_paper_heading { box-sizing: border-box; height: 100%; display: flex; align-items: center; padding-block: 0; }
/* Stuck rows stack flush: no inner boxes, and their add button stays inside the row instead of hanging over the next one. */
.research_view .research_paper_section > [data-sync].research_paper_heading { border-bottom: 1px solid var(--rv-line); outline-offset: -2px; }
.research_view .research_paper_section > .research_paper_heading.is_active { background: color-mix(in srgb, var(--solid, Highlight) 24%, var(--rv-sticky-bg)); }
.research_view .desk_overview_row[data-tag="header"]:not(.is_editing) > [data-block], .research_view .desk_overview_row[data-tag="point"]:not(.is_editing) > [data-block] { margin: 0; border: 0; border-radius: 0; background: transparent; outline-offset: -2px; }
.research_view .desk_overview_row[data-tag="point"]:not(.is_editing) > [data-block] { padding: 0 5rem 0 0; }
.research_view .desk_overview_row[data-tag="point"]:not(.is_editing):hover, .research_view .desk_overview_row[data-tag="point"]:has(> .is_active) { background: color-mix(in srgb, var(--accent, LinkText) 14%, var(--rv-sticky-bg)); }
.research_view .desk_overview_row[data-tag="point"] > .desk_overview_add { top: calc(var(--rv-step) / 2 - .65rem); bottom: auto; inset-inline: auto 2.6rem; }
.desk_overview:has(.desk_overview_form) .research_view .research_paper_section > .desk_overview_row[data-tag="point"], .desk_overview:has(.desk_overview_form) .research_view .research_paper > .desk_overview_row[data-tag="header"] { position: relative; top: auto; z-index: auto; }
.desk_overview_form button:not(.desk_map_view button), .desk_overview_kind { min-height: 2rem; box-sizing: border-box; font: inherit; font-size: .85em; padding: .3em .65em; border: 1px solid transparent; border-radius: .35rem; background: transparent; color: inherit; cursor: pointer; }
.desk_overview_bar .desk_overview_save { font-weight: 700; }
.desk_overview_status { flex: 1; min-width: 8rem; margin: 0; padding-inline: .4rem; font-size: .75em; }
.desk_overview_row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0; margin: .35rem 0 1.15rem; position: relative; }
.desk_overview_row > [data-block], .desk_overview_form { grid-column: 1; grid-row: 1; min-width: 0; }
.desk_overview_row > [data-block] { cursor: text; padding-inline-end: 2.8rem; }
.desk_overview_row > [data-block][hidden], .desk_overview > .research_view[hidden] { display: none !important; }
.desk_overview_row[data-tag="point"] > [data-block] { margin: 0; }
.desk_overview_delete { position: absolute; z-index: 3; inset-inline-end: .35rem; top: .3rem; display: grid; place-items: center; width: 1.9rem; height: 1.9rem; padding: .3rem; border: 1px solid var(--rv-line); border-radius: .35rem; background: var(--rv-sticky-bg); color: inherit; cursor: pointer; opacity: 0; }
.desk_overview_delete svg { width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.desk_overview_row:hover > .desk_overview_delete, .desk_overview_row:focus-within > .desk_overview_delete { opacity: 1; }
.desk_overview_add { position: absolute; bottom: -1rem; inset-inline-start: calc(50% - .7rem); z-index: 4; display: grid; place-items: center; width: 1.4rem; height: 1.25rem; padding: 0; border: 1px solid var(--rv-line); border-radius: .3rem; background: var(--rv-sticky-bg); color: inherit; cursor: pointer; font: 1rem/1 sans-serif; }
.research_view .desk_overview_row[data-tag="point"] > .desk_overview_choose { position: absolute; top: 100%; inset-inline: 0; margin: 0; }
.desk_overview_choose { grid-column: 1; position: relative; z-index: 5; display: flex; flex-wrap: wrap; gap: .3rem; padding: .5rem; margin-top: .5rem; border: 1px solid var(--rv-line); border-radius: .4rem; background: var(--rv-sticky-bg); }
.desk_overview_form { display: flex; flex-direction: column; gap: .4rem; padding: .55rem; border: 1px solid var(--rv-focus); border-radius: .45rem; background: var(--rv-sticky-bg); }
.desk_overview_format { display: flex; flex-wrap: wrap; align-items: center; gap: .2rem; width: fit-content; max-width: 100%; padding: .15rem .35rem; border: 1px solid var(--rv-line); border-radius: .4rem; }
.desk_overview_block_kind { padding-inline: .3rem .7rem; margin-inline-end: .3rem; border-inline-end: 1px solid var(--rv-line); font-size: .8em; }
.desk_overview_format button { min-width: 2rem; padding: .15em .45em; }
.desk_overview_citations { grid-column: 1; z-index: 45; position: relative; display: grid; gap: .5rem; width: min(100%, 38rem); box-sizing: border-box; padding: .75rem; border: 1px solid var(--rv-line); background: var(--rv-sticky-bg); }
.desk_overview_citation_path { display: flex; align-items: center; gap: .5rem; overflow-wrap: anywhere; }
.desk_overview_citation_prefix { display: flex; gap: .5rem; align-items: center; }
.desk_overview_citation_prefix input { width: auto !important; }
.desk_overview_citation_items { display: grid; gap: .25rem; max-height: 20rem; overflow: auto; }
.desk_overview_citation_items > button { display: flex; align-items: center; gap: .75rem; text-align: start; }
.desk_overview_citation_items .desk_files_icon { flex: 0 0 1.5em; }
.desk_overview_footnote { margin-block: .5rem; padding: .75rem; border-inline-start: 2px solid var(--rv-line); }
.desk_overview_token[role="button"] { cursor: pointer; }
.desk_overview_token[role="button"]:focus-visible { outline: 2px solid var(--rv-focus); }
.desk_program_initial { margin: 0; padding: .75rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.desk_program_initial[hidden] { display: none !important; }
.desk_overview_format_b { font-weight: bold !important; }
.desk_overview_format_i { font-style: italic !important; }
.desk_overview_format_u { text-decoration: underline; }
.desk_overview_form_actions { display: flex; gap: .35rem; }
.desk_overview_form textarea:not(.desk_map_view textarea), .desk_overview_form input:not(.desk_map_view input), .desk_overview_inline { width: 100%; box-sizing: border-box; padding: .45rem .6rem; color: inherit; background: transparent; border: 1px solid var(--rv-line); border-radius: .3rem; }
.desk_overview_form textarea { font: .85rem/1.5 ui-monospace, Menlo, Consolas, monospace; resize: vertical; min-height: 8rem; }
.desk_overview_form input:not(.desk_map_view input), .desk_overview_inline { font: inherit; line-height: 1.55; }
.desk_overview_inline { min-height: 4rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.desk_overview_token { display: inline; padding: .05em .3em; margin-inline: .15em; border: 1px solid var(--rv-line); border-radius: .25rem; font-size: .85em; }
.desk_overview_error { margin: 0; color: var(--error, #b00020); font-size: .85em; }
.desk_overview_error:empty { display: none; }
.desk_overview button:focus-visible, .desk_overview [tabindex]:focus-visible, .desk_overview_inline:focus-visible { outline: 2px solid var(--rv-focus); outline-offset: 2px; }
@media (hover: none) { .desk_overview_delete { opacity: 1; } }
@media (max-width: 640px) { .desk_overview { padding-inline: .55rem; } .desk_overview_status { flex-basis: 100%; order: 2; } }

.desk_overview_structured { display: grid; gap: .7rem; min-width: 0; }
.desk_overview_metadata { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: .5rem; }
.desk_overview_metadata label { display: grid; gap: .2rem; font-size: .8em; min-width: 0; }
.desk_overview_metadata input { min-width: 0; }
.desk_overview_equ_preview { min-height: 4rem; padding: 1rem; border: 1px solid var(--rv-line); border-radius: .35rem; overflow: auto; }
.desk_overview_table_tools { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; margin-bottom: .4rem; }
.desk_figure_canvas { position: relative; width: 100%; height: 28rem; min-height: 20rem; max-height: 70vh; overflow: hidden; }
.desk_figure_canvas > .desk_map_view { position: absolute; inset: 0; width: 100%; height: 100%; display: flex; flex-direction: column; grid-area: auto; }
.desk_figure_canvas .desk_map_surface { min-height: 0; width: 100%; }
.desk_figure_canvas .desk_map_tools { max-width: calc(100% - 1rem); flex-wrap: wrap; }
.desk_figure_canvas .desk_map_tool_group { flex-wrap: wrap; }
.desk_overview[data-figure-editing="true"] { display: flex; flex-direction: column; overflow: hidden; padding-bottom: .5rem; }
.desk_overview_figure_view { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: .5rem; transform-origin: 0 0; }
.desk_overview_figure_nav { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; flex: none; position: relative; z-index: 2; }
.desk_overview_figure_back { font: inherit; color: inherit; background: var(--rv-sticky-bg); border: 1px solid var(--rv-line, currentColor); border-radius: .35rem; padding: .3rem .65rem; cursor: pointer; }
.desk_overview_figure_view > .desk_overview_form, .desk_overview_figure_view .desk_overview_structured, .desk_overview_figure_view .desk_overview_figure { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.desk_overview_figure_form { padding: 0; border: 0; border-radius: 0; background: transparent; }
.desk_overview_figure_form > .desk_overview_form_actions { justify-content: flex-end; flex: none; }
.desk_overview_figure_nav .desk_overview_format { border: 0; padding: 0; }
.desk_overview_figure_nav .desk_overview_block_kind { display: none; }
.desk_overview_figure_properties { position: relative; min-width: 0; max-width: 100%; }
.desk_overview_figure_properties summary { cursor: pointer; padding: .35rem .5rem; overflow-wrap: anywhere; }
.desk_overview_figure_properties .desk_overview_metadata { position: absolute; inset-block-start: 100%; inset-inline-start: 0; width: min(36rem, 65vw); box-sizing: border-box; background: var(--rv-sticky-bg); padding: .75rem; border: 1px solid var(--rv-line); border-radius: .4rem; z-index: 3; }
.desk_overview_figure_view .desk_overview_structured { gap: 0; }
.desk_overview_figure_view .desk_figure_canvas { flex: 1; height: auto; min-height: 0; max-height: none; }
.desk_overview_figure_view .desk_overview_form > .desk_overview_error:empty { display: none; }
@media (max-width: 640px) { .desk_overview_figure_view .desk_overview_metadata { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.desk_overview_table_tools input[type="number"] { width: 4.5rem; }
.desk_overview_table_tools label { display: flex; gap: .3rem; align-items: center; font-size: .85em; }
.desk_overview_table_tools input[type="checkbox"] { width: auto; }
.desk_overview_table_grid { max-width: 100%; overflow: auto; }
.desk_overview_table_grid table { border-collapse: collapse; width: max-content; min-width: 100%; }
.desk_overview_table_grid td, .desk_overview_table_grid th { min-width: 8rem; padding: .2rem; border: 1px solid var(--rv-line); }
.desk_overview_table_grid .desk_overview_inline { min-height: 2.2rem; border: 0; border-radius: 0; }
.desk_overview_ghosts { display: flex; flex-wrap: wrap; gap: .35rem; padding: .4rem 0; }
.desk_overview_authors { display:inline-flex; flex-wrap:wrap; align-items:center; gap:.4em; margin:.75em 0; }
.desk_author_chip { display:inline-flex; align-items:center; gap:.15em; max-width:100%; border:1px solid currentColor; border-radius:1.5em; padding:.1em .4em; }
.desk_author_chip > button { margin:0; min-width:1.5em; padding:.2em; border:0; background:none; color:inherit; font:inherit; }
.desk_author_chip > input { min-width:8em; width:17em; max-width:45vw; font:inherit; }
.desk_author_chip .desk_author_address { overflow-wrap:anywhere; }
.desk_author_admin { font-size:.75em; padding:.25em; }
.desk_author_write[aria-pressed="false"] { opacity:.4; }
@media print { .desk_overview_authors, .desk_overview_visibility { display:none!important; } .research_paper_authors[hidden] { display:flex!important; } }
.desk_overview_hint { display: block; font-size: .75em; }
.desk_overview_ghost { font: inherit; font-size: .8em; opacity: .65; border: 1px dashed currentColor; border-radius: .3rem; background: none; color: inherit; cursor: pointer; }
.desk_overview_ghost:focus-visible { opacity: 1; }
.desk_overview_inline:empty, .desk_overview_row > [data-block]:empty { min-height: 1.5em; }
.desk_overview_inline:is([data-block-kind="ol"], [data-block-kind="code"]) { padding-inline-start: 2.5em; }
.desk_overview_inline[data-block-kind="code"] { font-family: monospace; white-space: pre-wrap; }
@media print { .desk_overview_ghosts, .desk_overview_hint, .desk_overview_bar, .desk_overview_delete, .desk_overview_add, .desk_overview_choose, .desk_overview_form { display: none !important; } }
`
