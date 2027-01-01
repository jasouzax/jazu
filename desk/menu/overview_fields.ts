/** Structured block controls keep authored metadata and inline cell content intact. */
import type { Content_Block } from "../../shared/content/editor.ts"
import { math_nodes, math_valid } from "../../shared/research/math.ts"
import { to_dom } from "../../shared/vnode/vnode.tsx"
import { inline_block, inline_field } from "./overview_inline.ts"
import { figure_field } from "./overview_figure.ts"
import { text } from "../index.ts"

export const structured_block = (block: Content_Block) => ["fig", "equ", "table", "window"].includes(block.tag)
const t = (key: string) => text(`site_overview_${key}`)
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, name = "") => { const node = document.createElement(tag); node.className = name; return node }
export function structured_field(original: Content_Block, changed: () => void, current_output?: () => string | undefined) {
    const draft = structuredClone(original), element = el("div", "desk_overview_structured"), metadata = el("div", "desk_overview_metadata"), values = new Map<string, HTMLInputElement>()
    for (const key of draft.tag === "window" ? ["id", "name", "path", "type", "mode", "split", "head"] : ["name", "id", "prefix", ...(draft.tag === "fig" ? ["alt"] : [])]) {
        const label = el("label"), input = el("input"); label.append(t(`meta_${key}`)); input.value = draft.attrs[key] ?? ""; input.ariaLabel = t(`meta_${key}`); label.append(input); metadata.append(label); values.set(key, input)
        input.addEventListener("input", changed)
    }
    element.append(metadata)
    let history: ReturnType<typeof figure_field>["history"] | undefined
    let read = () => draft, dispose = () => {}
    if (draft.tag === "window") {
        const output_view = draft.attrs.mode !== "edit" && draft.attrs.edit !== "true"
        const data = el("textarea"); data.value = draft.attrs.data || ""; data.ariaLabel = t("window_data"); data.rows = 8; data.addEventListener("input", changed); element.append(data)
        const autorun = el("select"), output = el("textarea"), autorun_label = el("label"), output_label = el("label"), capture = el("button")
        autorun.ariaLabel = t("meta_autorun")
        for (const value of ["save", "manual"]) { const option = el("option"); option.value = value; option.textContent = t(`autorun_${value}`); autorun.append(option) }
        autorun.value = draft.attrs.autorun || "save"; autorun.addEventListener("change", changed)
        output.value = draft.attrs.output || ""; output.ariaLabel = t("meta_output"); output.rows = 8; output.addEventListener("input", changed)
        capture.type = "button"; capture.textContent = t("capture_output"); capture.disabled = !current_output
        capture.addEventListener("click", () => { const text = current_output?.(); if (text !== undefined) { output.value = text; changed() } })
        autorun_label.append(t("meta_autorun"), autorun); output_label.append(t("meta_output"), output)
        if (output_view) element.append(autorun_label, output_label, capture)
        read = () => {
            const attrs: Record<string, string> = { ...draft.attrs }
            if (data.value || draft.attrs.data !== undefined || !values.get("path")?.value && !values.get("split")?.value) attrs.data = data.value
            if (output_view) {
                attrs.autorun = autorun.value
                if (output.value || draft.attrs.output !== undefined) attrs.output = output.value
            }
            return { ...draft, attrs, children: [] }
        }
    } else if (draft.tag === "fig") {
        const figure = figure_field(draft, changed); element.append(figure.element); read = () => figure.read(); dispose = figure.dispose; history = figure.history
    } else if (draft.tag === "equ") {
        const code = el("textarea"), preview = el("div", "desk_overview_equ_preview"), error = el("p", "desk_overview_error")
        code.value = draft.text; code.rows = 4; code.spellcheck = false; code.ariaLabel = t("latex"); error.setAttribute("role", "alert")
        const render = () => { preview.replaceChildren(to_dom({ tag: null, attrs: {}, children: math_nodes(code.value, true) })); error.textContent = code.value.trim() && math_valid(code.value) ? "" : t("equ_invalid") }
        code.addEventListener("input", () => { render(); changed() }); render(); element.append(code, preview, error)
        read = () => { if (!code.value.trim() || !math_valid(code.value)) throw new Error(t("equ_invalid")); return { ...draft, text: code.value, parts: undefined, children: [] } }
    } else {
        let rows = draft.children.filter(row => row.tag === "tr"), fields: { field: HTMLElement, cell: Content_Block, row: number, index: number }[] = []
        if (!rows.length) rows = [{ tag: "tr", attrs: {}, text: "", children: [{ tag: "td", attrs: {}, text: "", children: [] }] }]
        const controls = el("div", "desk_overview_table_tools"), grid = el("div", "desk_overview_table_grid"), row_pick = el("input"), column_pick = el("input"), header = el("input")
        const span = (cell: Content_Block) => Math.max(1, Math.min(99, Number(cell.attrs.colspan) || 1))
        const width = () => Math.max(1, ...rows.map(row => row.children.reduce((n, cell) => n + span(cell), 0)))
        row_pick.type = column_pick.type = "number"; row_pick.min = column_pick.min = "1"; row_pick.value = column_pick.value = "1"; row_pick.ariaLabel = t("table_row"); column_pick.ariaLabel = t("table_column"); header.type = "checkbox"
        const header_label = el("label"), row_label = el("label"), column_label = el("label")
        header_label.append(header, t("table_header")); row_label.append(t("table_row"), row_pick); column_label.append(t("table_column"), column_pick); controls.append(row_label, column_label, header_label)
        const flush = () => { for (const item of fields) rows[item.row].children[item.index] = inline_block(item.field, item.cell) }
        const selected_row = () => Math.max(0, Math.min(rows.length - 1, Math.floor(Number(row_pick.value) - 1) || 0)), selected_column = () => Math.max(0, Math.min(width() - 1, Math.floor(Number(column_pick.value) - 1) || 0))
        const blank = (tag = "td"): Content_Block => ({ tag, attrs: {}, text: "", children: [] })
        const mutate = (action: () => void) => { flush(); action(); for (const row of rows) { row.parts = undefined; row.text = "" }; draw(); changed() }
        const buttons: HTMLButtonElement[] = []
        for (const [key, action] of [
            ["table_add_row", () => { const index = selected_row(); rows.splice(index + 1, 0, { tag: "tr", attrs: {}, text: "", children: Array.from({ length: width() }, () => blank()) }); row_pick.value = String(index + 2) }],
            ["table_remove_row", () => { rows.splice(selected_row(), 1); row_pick.value = String(Math.min(Number(row_pick.value), rows.length)) }],
            ["table_add_column", () => { const column = selected_column() + 1; for (const row of rows) { let at = 0, inserted = false; for (let i = 0; i < row.children.length; i++) { const cell = row.children[i], end = at + span(cell); if (column < end) { cell.attrs.colspan = String(span(cell) + 1); inserted = true; break }; if (column === end) { row.children.splice(i + 1, 0, blank(cell.tag)); inserted = true; break }; at = end }; if (!inserted) row.children.push(blank()) }; column_pick.value = String(column + 1) }],
            ["table_remove_column", () => { const column = selected_column(); for (const row of rows) { let at = 0; for (let i = 0; i < row.children.length; i++) { const cell = row.children[i]; if (column < at + span(cell)) { if (span(cell) > 1) cell.attrs.colspan = String(span(cell) - 1); else row.children.splice(i, 1); break }; at += span(cell) }; if (!row.children.length) row.children.push(blank()) }; column_pick.value = String(Math.max(1, Math.min(Number(column_pick.value), width()))) }],
        ] as [string, () => void][]) { const button = el("button"); button.type = "button"; button.textContent = t(key); button.addEventListener("click", () => mutate(action)); controls.append(button); buttons.push(button) }
        function draw(): void {
            fields = []; const table = el("table"), body = el("tbody"); table.append(body)
            rows.forEach((row, r) => { const tr = el("tr"); body.append(tr); let column = 1
                row.children.forEach((cell, index) => { const td = el(cell.tag === "th" ? "th" : "td"), field = inline_field(cell, document), col = column; td.colSpan = span(cell); field.ariaLabel = t("table_cell").replace("{row}", String(r + 1)).replace("{column}", String(col)); field.addEventListener("focusin", () => { row_pick.value = String(r + 1); column_pick.value = String(col) }); field.addEventListener("input", changed); td.append(field); tr.append(td); fields.push({ field, cell, row: r, index }); column += span(cell) })
            }); grid.replaceChildren(table); row_pick.max = String(rows.length); column_pick.max = String(width()); header.checked = rows[0].children.every(cell => cell.tag === "th")
            buttons[0].disabled = rows.length >= 100; buttons[1].disabled = rows.length <= 1; buttons[2].disabled = width() >= 50; buttons[3].disabled = width() <= 1
        }
        header.addEventListener("change", () => mutate(() => { for (const cell of rows[0].children) cell.tag = header.checked ? "th" : "td" }))
        draw(); element.append(controls, grid)
        read = () => { flush(); return { ...draft, text: "", parts: undefined, children: rows } }
    }
    return { element, metadata, dispose, history, read(): Content_Block {
        const block = read(); block.attrs = { ...block.attrs }
        for (const [key, input] of values) { if (input.value !== (original.attrs[key] ?? "")) { if (input.value) block.attrs[key] = input.value; else delete block.attrs[key] } }
        if (block.attrs.id && !/^[A-Za-z][A-Za-z0-9_-]*$/.test(block.attrs.id)) throw new Error(t("invalid_id"))
        return block
    } }
}
