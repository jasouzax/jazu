/** Shared program chrome. Adapters own executions; closing this view only releases UI subscriptions. */
import { Terminal } from "@xterm/xterm"
import { FitAddon } from "@xterm/addon-fit"
import { text } from "../../index.ts"
import { site_url } from "../../site/root.ts"
import { log_stamp, type Log_Store } from "../../server/script_model.ts"
import type { Program_Run } from "../../../shared/protocol/wire.ts"
import { reference_body } from "./reference.ts"
import { token_map, coloured_nodes } from "../text/syntax.ts"

export type Program_Display = { id: string, label: string, version?: string, mount(signal: AbortSignal): HTMLElement }
export type Program_Session = {
    available?: boolean, problem?: string, can_evaluate?: boolean, auto_on_save?: boolean, initial_output?: string,
    key: string, language: string, store: Log_Store, auto: boolean, retry?: boolean, restarting?: boolean,
    subscribe(listener: () => void): () => void,
    displays(): Program_Display[], start(): void, stop(): void, clear(): void,
    set_auto(value: boolean): void, set_retry?(value: boolean): void,
    input(data: string): void, evaluate?(code: string): void,
    reference?(signal: AbortSignal): HTMLElement,
}
export const active_phase = (run?: Program_Run): boolean => !!run && ["setup", "compile", "running"].includes(run.phase)

export function program_view(session: Program_Session, signal: AbortSignal): HTMLElement {
    const root = document.createElement("div"), body = document.createElement("div"), groups = document.createElement("div"), toolbar = document.createElement("div")
    root.className = "desk_program"; body.className = "desk_program_body"; groups.className = "desk_program_groups"; toolbar.className = "desk_program_tools"
    toolbar.setAttribute("role", "toolbar"); toolbar.setAttribute("aria-label", text("program_tools"))
    const tabs = document.createElement("div"); tabs.className = "desk_program_tabs"; tabs.setAttribute("role", "tablist")
    let selected = "console", errors_only = false, expanded = "", newest = "", display_key = "", display_controller: AbortController | undefined
    let pending_frame = 0
    const display = document.createElement("div"); display.className = "desk_program_display"; display.hidden = true
    const button = (label: string, action: () => void): HTMLButtonElement => {
        const element = document.createElement("button"); element.type = "button"; element.textContent = label; element.addEventListener("click", action); return element
    }
    const console_tab = button(text("program_console"), () => { selected = "console"; paint() })
    console_tab.setAttribute("role", "tab"); tabs.append(console_tab)
    const reference = button(text("program_reference"), () => { selected = "reference"; paint() }); reference.setAttribute("role", "tab"); tabs.append(reference)
    const filter = button("", () => { errors_only = !errors_only; for (const row of rows.values()) row.reset = true; paint() })
    const clear = button("", () => session.clear()); clear.title = text("program_clear")
    const toggle = button("", () => { if (session.restarting || active_phase(session.store.runs(session.key).at(-1))) session.stop(); else { selected = "console"; session.start() } })
    const auto = button("↻", () => session.set_auto(!session.auto)); auto.title = auto.ariaLabel = text(session.auto_on_save ? "program_auto_save" : "program_auto")
    const restart = button("⟳", () => { selected = "console"; session.start() }); restart.title = restart.ariaLabel = text("program_restart")
    const pair = (...elements: HTMLElement[]) => { const group = document.createElement("div"); group.className = "desk_program_buttons"; group.setAttribute("role", "group"); group.append(...elements); return group }
    const execution = pair(toggle, restart, auto)
    const error_count = document.createElement("span"), log_count = document.createElement("span")
    error_count.className = log_count.className = "desk_program_badge"; error_count.setAttribute("aria-hidden", "true"); log_count.setAttribute("aria-hidden", "true")
    filter.append(text("program_errors"), error_count); clear.append("⌫", log_count)
    let retry: HTMLButtonElement | undefined
    if (session.set_retry) { retry = button("⟳", () => session.set_retry!(!session.retry)); retry.title = retry.ariaLabel = text("program_retry"); execution.append(retry) }
    toolbar.append(tabs, pair(filter, clear), execution)
    const dock = document.createElement("div"); dock.className = "desk_program_dock"
    const initial = document.createElement("pre"); initial.className = "desk_program_initial"; initial.setAttribute("role", "log")
    body.append(initial, groups, display); root.append(body, dock)
    if (!document.querySelector("link[data-terminal-css]")) {
        const css = document.createElement("link"); css.rel = "stylesheet"; css.href = site_url("/assets/terminal/xterm-5.5.0.css"); css.dataset.terminalCss = "1"; document.head.append(css)
    }
    const rows = new Map<string, { element: HTMLDetailsElement, caption: HTMLElement, screen: HTMLElement, terminal?: Terminal, fit?: FitAddon, observer?: ResizeObserver, last?: number, reset: boolean }>()
    const display_tabs = new Map<string, HTMLButtonElement>()
    const draw_terminal = (id: string): void => {
        const row = rows.get(id)!
        if (!row.element.open || selected !== "console") return
        if (!row.terminal) {
            row.terminal = new Terminal({ allowTransparency: true, convertEol: true, cursorBlink: true, screenReaderMode: true, fontSize: 14, scrollback: 4000 })
            row.fit = new FitAddon(); row.terminal.loadAddon(row.fit); row.terminal.open(row.screen)
            const style = getComputedStyle(root)
            row.terminal.options.theme = { background: "#00000000", foreground: style.color, cursor: style.color }
            row.observer = new ResizeObserver(() => { if (row.screen.isConnected && row.screen.clientWidth && row.screen.clientHeight) row.fit?.fit() }); row.observer.observe(row.screen)
            row.terminal.onData(data => {
                const run = session.store.runs(session.key).at(-1)
                if (run?.id !== id || run.phase !== "running") return
                if (data === "\x03") { session.stop(); return }
                session.input(data)
            })
        }
        const entries = session.store.get(session.key, errors_only).filter(entry => entry.run_id === id)
        let start = row.last === undefined ? 0 : entries.findIndex(entry => entry.id === row.last) + 1
        if (row.reset || (row.last !== undefined && !start)) { row.terminal.reset(); start = 0; row.reset = false }
        for (const entry of entries.slice(start)) row.terminal.write(entry.text)
        row.last = entries.at(-1)?.id
        requestAnimationFrame(() => { if (!signal.aborted && row.screen.clientWidth && row.screen.clientHeight) row.fit?.fit() })
    }
    const js_form = document.createElement("form"), js_input = document.createElement("textarea"), command = document.createElement("div"), colouring = document.createElement("pre")
    const evaluate_button = button("↵", () => js_form.requestSubmit()); evaluate_button.ariaLabel = evaluate_button.title = text("program_evaluate")
    const colour_command = () => { const value = js_input.value, map = token_map(value, "text/javascript"); colouring.replaceChildren(...(map ? coloured_nodes(value, map, 0, value.length, false) : [document.createTextNode(value)])); colouring.scrollLeft = js_input.scrollLeft; colouring.scrollTop = js_input.scrollTop }
    {
        js_form.className = "desk_program_javascript"; js_input.setAttribute("aria-label", text("program_javascript")); js_input.placeholder = text("program_javascript"); js_input.autocomplete = "off"
        command.className = "desk_program_command"; colouring.setAttribute("aria-hidden", "true"); js_input.rows = 1; js_input.spellcheck = false
        command.append(colouring, js_input); js_form.append(command, evaluate_button)
        js_input.addEventListener("input", colour_command); js_input.addEventListener("scroll", colour_command)
        js_input.addEventListener("keydown", event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); js_form.requestSubmit() } })
        js_form.addEventListener("submit", event => { event.preventDefault(); if (!js_input.disabled && js_input.value.trim() && session.evaluate) { session.evaluate(js_input.value); js_input.value = ""; colour_command() } })
        dock.append(js_form, toolbar)
    }
    function paint(): void {
        if (pending_frame) { cancelAnimationFrame(pending_frame); pending_frame = 0 }
        if (signal.aborted) return
        const runs = session.store.runs(session.key), current = runs.at(-1)
        const entries = session.store.get(session.key), errors = entries.filter(entry => entry.level === "error")
        const error_runs = new Set(errors.map(entry => entry.run_id))
        const added = current && current.id !== newest
        if (added) { newest = current.id; expanded = current.id }
        if (current && !runs.some(run => run.id === expanded)) expanded = current.id
        for (const [id, row] of rows) if (!runs.some(run => run.id === id)) { row.observer?.disconnect(); row.terminal?.dispose(); row.element.remove(); rows.delete(id) }
        for (const run of runs) {
            if (!rows.has(run.id)) {
                const element = document.createElement("details"), caption = document.createElement("summary"), screen = document.createElement("div"), content = document.createElement("div"), loading = document.createElement("div")
                element.className = "desk_program_run"; content.className = "desk_program_run_body"; screen.className = "desk_program_terminal"; screen.setAttribute("role", "log"); screen.setAttribute("aria-label", text("program_console"))
                loading.className = "desk_program_loading"; loading.setAttribute("aria-hidden", "true"); const spinner = document.createElement("span"); spinner.textContent = "◌"; loading.append(spinner)
                content.append(screen, loading); element.append(caption, content); groups.append(element)
                rows.set(run.id, { element, caption, screen, reset: false })
                element.addEventListener("toggle", () => { if (element.open && expanded !== run.id) { expanded = run.id; paint() } else if (!element.open && expanded === run.id) expanded = "" })
            }
            const row = rows.get(run.id)!; row.element.dataset.phase = run.phase; row.element.open = expanded === run.id
            const has_errors = error_runs.has(run.id)
            row.element.dataset.errors = String(has_errors)
            row.caption.textContent = `${log_stamp(run.time)} — ${text(`program_phase_${run.phase === "success" && has_errors ? "error" : run.phase}`)}`
            draw_terminal(run.id)
        }
        initial.textContent = session.initial_output ?? ""
        initial.hidden = selected !== "console" || session.initial_output === undefined || !!entries.length || current?.phase === "success"
        if (!runs.length && session.initial_output === undefined) { groups.dataset.empty = session.problem || text("program_empty") } else delete groups.dataset.empty
        error_count.textContent = String(errors.length); error_count.hidden = !errors.length; filter.ariaLabel = `${text("program_errors")} (${errors.length})`; filter.setAttribute("aria-pressed", String(errors_only))
        log_count.textContent = String(entries.length); log_count.hidden = !entries.length; clear.ariaLabel = `${text("program_clear")} (${entries.length})`
        toggle.textContent = text(session.restarting || active_phase(current) ? "server_script_stop" : "server_script_start")
        toggle.disabled = auto.disabled = restart.disabled = session.available === false
        if (retry) retry.disabled = session.available === false
        auto.setAttribute("aria-pressed", String(session.auto)); retry?.setAttribute("aria-pressed", String(!!session.retry))
        reference.setAttribute("aria-selected", String(selected === "reference")); console_tab.setAttribute("aria-selected", String(selected === "console"))
        const displays = session.displays()
        for (const [id, tab] of display_tabs) if (!displays.some(display => display.id === id)) { tab.remove(); display_tabs.delete(id) }
        for (const item of displays) {
            let tab = display_tabs.get(item.id)
            if (!tab) { tab = button(item.label, () => { selected = item.id; paint() }); tab.dataset.programDisplay = item.id; tab.setAttribute("role", "tab"); display_tabs.set(item.id, tab); tabs.insertBefore(tab, reference) }
            if (tab.textContent !== item.label) tab.textContent = item.label
            tab.setAttribute("aria-selected", String(selected === item.id))
        }
        const tab_buttons = [...tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
        const active_tab = tab_buttons.find(tab => tab.getAttribute("aria-selected") === "true") || console_tab
        for (const tab of tab_buttons) tab.tabIndex = tab === active_tab ? 0 : -1
        js_form.hidden = !session.evaluate; js_input.disabled = !current || session.available === false || session.can_evaluate === false; evaluate_button.disabled = js_input.disabled
        groups.hidden = selected !== "console"; display.hidden = selected === "console"
        const shown_display = displays.find(item => item.id === selected)
        const key = selected === "reference" ? `reference:${session.language}` : `${selected}:${shown_display?.version || shown_display?.id || current?.id || ""}`
        if (key !== display_key) {
            display_controller?.abort(); display.replaceChildren(); display_key = key
            if (selected === "reference") {
                if (session.reference) { display_controller = new AbortController(); display.append(session.reference(display_controller.signal)) }
                display.append(reference_body(session.language, text))
            } else if (selected !== "console") {
                const item = shown_display
                if (item) { display_controller = new AbortController(); display.append(item.mount(display_controller.signal)) }
                else if (displays.length) { selected = displays[0].id; display_key = ""; paint() }
                else if (!active_phase(current)) { selected = "console"; display_key = ""; paint() }
                else display.textContent = text(`program_phase_${current!.phase}`)
            }
        }
        if (added) requestAnimationFrame(() => { if (!signal.aborted) groups.scrollTop = groups.scrollHeight })
    }
    tabs.addEventListener("keydown", event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return
        const list = [...tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]')], index = list.indexOf(event.target as HTMLButtonElement)
        if (index < 0) return
        event.preventDefault()
        const next = event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : (index + (event.key === "ArrowLeft" ? -1 : 1) + list.length) % list.length
        list[next].click(); list[next].focus()
    })
    const off = session.subscribe(() => {
        if (session.store.runs(session.key).at(-1)?.id !== newest) paint()
        else if (!pending_frame) pending_frame = requestAnimationFrame(paint)
    })
    signal.addEventListener("abort", () => { off(); cancelAnimationFrame(pending_frame); display_controller?.abort(); for (const row of rows.values()) { row.observer?.disconnect(); row.terminal?.dispose() } }, { once: true })
    paint(); return root
}
