/* On-screen keyboard as an ordinary desk window: tiled, movable and resizable, with only the move button in its head. */
import { state, new_window, close_window, focus_window, refresh_tab, type desk_window } from "../index.ts"
import { render_window } from "../window/index.ts"
import type { Desktop_Request } from "../../shared/host/desktop.ts"
import { native_text } from "./text.ts"

type Request = <T>(value: Desktop_Request) => Promise<T>
const sticky_keys = ["shift", "control", "alt", "meta"]
const labels: Record<string, string> = { Escape: "Esc", Backspace: "⌫", Enter: "⏎", Tab: "Tab", shift: "⇧", control: "Ctrl", meta: "Super", alt: "Alt", " ": "Space", Up: "↑", Down: "↓", Left: "←", Right: "→", PrintScreen: "PrtSc", Delete: "Del", Insert: "Ins", PageUp: "PgUp", PageDown: "PgDn" }
const shifted = Object.fromEntries([..."`1234567890-=[]\\;',./"].map((key, i) => [key, '~!@#$%^&*()_+{}|:"<>?'[i]]))
const layouts: Record<string, string[][]> = {
    ABC: [["Escape", ..."`1234567890-=", "Backspace"], ["Tab", ..."qwertyuiop[]\\"], [..."asdfghjkl;'", "Enter"], ["shift", ..."zxcvbnm,./", "Up", "shift"], ["control", "meta", "alt", " ", "Left", "Down", "Right"]],
    Fn: [["F1", "F2", "F3", "F4", "F5", "F6"], ["F7", "F8", "F9", "F10", "F11", "F12"], ["PrintScreen", "Insert", "Delete", "Backspace"], ["Home", "End", "PageUp", "PageDown"], ["Escape", "Tab", "Up", "Enter"], ["control", "alt", "shift", "Left", "Down", "Right"]]
}
const blocks: [string, number][] = [["Latin-1", 0xa0], ["Latin Extended", 0x100], ["Greek", 0x390], ["Cyrillic", 0x410], ["Punctuation", 0x2010], ["Currency", 0x20a0], ["Letterlike", 0x2100], ["Arrows", 0x2190], ["Math", 0x2200], ["Technical", 0x2300], ["Box drawing", 0x2500], ["Shapes", 0x25a0], ["Symbols", 0x2600], ["Dingbats", 0x2700], ["Hiragana", 0x3040], ["Katakana", 0x30a0], ["Emoji: nature", 0x1f300], ["Emoji: objects", 0x1f400], ["Emoji: faces", 0x1f600], ["Emoji: travel", 0x1f680], ["Emoji: more", 0x1f900]]

function make<K extends keyof HTMLElementTagNameMap>(tag: K, name = "", text = ""): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag); node.className = name; node.textContent = text; return node
}

export function screen_keyboard(request: Request) {
    let item: desk_window | null = null, observer: ResizeObserver | null = null, typed: HTMLElement | null = null
    let page = "ABC", start = 0xa0, rows = 4, compact = false, queue = Promise.resolve()
    const sticky = new Set<string>()
    const body = make("div", "desk_keyboard")
    const inside = (target: EventTarget | null) => target instanceof Node && !!item?.el.contains(target)

    const send = (value: Desktop_Request) => {
        // Moving the keyboard window takes focus away from the field being typed into.
        if (typed?.isConnected && document.activeElement !== typed) typed.focus({ preventScroll: true })
        queue = queue.then(() => request<void>(value)).catch(error => console.error("On-screen keyboard:", error))
    }
    const upper = (key: string) => key.length === 1 && sticky.has("shift") ? shifted[key] ?? key.toUpperCase() : key
    const button = (label: string, run: () => void, name = "") => {
        const node = make("button", name, label); node.type = "button"; node.addEventListener("click", run); return node
    }
    const press = (key: string) => {
        if (sticky_keys.includes(key)) { sticky.has(key) ? sticky.delete(key) : sticky.add(key) }
        else {
            send(key === "PrintScreen" ? { op: "input_screenshot" } : { op: "input_key", key: upper(key), modifiers: [...sticky] })
            sticky.clear()
        }
        draw()
    }
    const line = (...nodes: HTMLElement[]) => { const row = make("div", "desk_keyboard_row"); row.append(...nodes); return row }
    const characters = (): HTMLElement[] => {
        const hex = (value: number) => value.toString(16).toUpperCase().padStart(4, "0")
        const select = make("select")
        for (const [name, first] of blocks) { const option = make("option", "", name); option.value = String(first); select.append(option) }
        select.value = String([...blocks].reverse().find(([, first]) => first <= start)?.[1] ?? blocks[0][1])
        select.addEventListener("change", () => { start = Number(select.value) & ~15; draw() })
        const turn = (step: number) => { start = Math.min(0x1ffff - rows * 16 + 1, Math.max(0x20, start + step * rows * 16)); draw() }
        const status = make("output", "", `U+${hex(start)}`)
        const table = make("div", "desk_keyboard_table")
        table.append(make("b"), ...Array.from({ length: 16 }, (_, column) => make("b", "", column.toString(16).toUpperCase())))
        for (let row = 0; row < rows; row++) {
            table.append(make("b", "", `${hex(start + row * 16).slice(0, -1)}_`))
            for (let column = 0; column < 16; column++) {
                const code = start + row * 16 + column, value = String.fromCodePoint(code), usable = /[^\p{C}\p{Z}\p{M}]/u.test(value)
                const cell = button(usable ? value : "", () => { status.textContent = `${value} U+${hex(code)}`; send({ op: "input_text", text: value }) })
                cell.disabled = !usable; cell.title = `U+${hex(code)}`; table.append(cell)
            }
        }
        return [line(select, button("‹", () => turn(-1)), status, button("›", () => turn(1))), table]
    }
    const draw = () => {
        const tabs = line(...["ABC", "Fn", "Chars"].map(name => { const node = button(name, () => { page = name; draw() }); node.setAttribute("aria-pressed", String(page === name)); return node }),
            button("✕", () => close_window(item)))
        tabs.classList.add("desk_keyboard_tabs")
        const keys = page === "Chars" ? characters() : layouts[page].flatMap(row => {
            // A narrow or tall window wraps long rows, so keys stay wide enough to hit.
            const size = compact ? Math.ceil(row.length / Math.ceil(row.length / 7)) : row.length
            return Array.from({ length: Math.ceil(row.length / size) }, (_, part) => line(...row.slice(part * size, (part + 1) * size).map(key => {
                const node = button(labels[key] ?? upper(key), () => press(key), key === " " ? "desk_keyboard_space" : "")
                if (sticky_keys.includes(key)) node.setAttribute("aria-pressed", String(sticky.has(key)))
                return node
            })))
        })
        body.replaceChildren(tabs, ...keys)
    }

    // Before the desk's own handlers: pressing a key must neither focus this window nor blur the text field.
    const pressed = (event: PointerEvent) => {
        if (body.contains(event.target as Node)) {
            event.stopPropagation()
            if (!(event.target as Element).closest("select")) event.preventDefault()
        } else if (!inside(event.target)) void request({ op: "input_focus" }).catch(console.error)
    }
    const focused = (event: FocusEvent) => { if (!inside(event.target)) typed = event.target as HTMLElement }
    const closed = () => {
        observer?.disconnect(); item = null
        window.removeEventListener("pointerdown", pressed, true); document.removeEventListener("focusin", focused)
    }
    const open = () => {
        if (item && state.windows.includes(item)) return
        closed()
        if (!state.desk || state.desk.hasAttribute("data-fixed")) throw new Error(native_text("keyboard_need_desk"))
        const previous = state.focused
        typed = document.activeElement as HTMLElement | null
        const created = item = new_window()
        if (!created) throw new Error(native_text("keyboard_need_desk"))
        // A native body keeps the window out of saved sessions and file opening.
        created.native = { id: "keyboard", body, focus: () => {}, close: async () => { closed() } }
        created.name = native_text("tray_keyboard"); created.mime = "application/x-keyboard"
        created.el.dataset.keyboard = ""
        render_window(created); refresh_tab(created)
        created.el.querySelector<HTMLElement>('button[data-move="bottom"]')?.click()
        observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect
            const narrow = width < 560 || width < height * 1.1, fit = Math.min(8, Math.max(2, Math.floor((height - 110) / 40)))
            if (narrow !== compact || fit !== rows) { compact = narrow; rows = fit; draw() }
        })
        observer.observe(body); draw()
        window.addEventListener("pointerdown", pressed, true); document.addEventListener("focusin", focused)
        focus_window(previous)
    }
    const shut = () => { if (item && state.windows.includes(item)) close_window(item); else closed() }
    return { open, close: shut, shown: () => !!item && state.windows.includes(item) }
}
