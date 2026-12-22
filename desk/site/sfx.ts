/* Theme sound effects (https://uisfx.com, synthesized in the browser; no audio files).
   Owns which user action plays which cue. The pack is theme data (`--sfx-pack` in each theme XML) and the
   Sound/Mute choice belongs to the theme menu (menus.ts). Listens only: never changes the DOM or an event. */
import { createUISFX, packNames, type CueName, type PackName, type UISFXPlayer } from "uisfx"
import { sound_enabled, save_sound } from "./menus.ts"

const fallback_pack: PackName = "mechanical"
let player: UISFXPlayer | null = null
/** Cached because reading computed style during a hover forces a style recalculation before the sound. */
let active_pack: PackName | null = null
/** Cues that follow the pointer or keys so closely that synthesizing on first use would be heard as lag. */
const instant: CueName[] = ["hover", "press", "release", "typing", "open", "close", "forward", "select"]

/** The active theme's pack. While a theme is loading there is none, so the previous one stays. */
function theme_pack(): PackName {
    if (active_pack) return active_pack
    const name = getComputedStyle(document.documentElement).getPropertyValue("--sfx-pack").trim() as PackName
    if (!packNames.includes(name)) return player?.getPack() ?? fallback_pack
    return active_pack = name
}

function ready_player(): UISFXPlayer {
    const pack = theme_pack()
    player ??= createUISFX({ pack, volume: 0.6 })
    player.setPack(pack)
    return player
}

/** Starts audio and synthesizes the frequent cues before they are needed. Cheap to repeat: both are cached. */
function warm_sfx(): void {
    if (!sound_enabled()) return
    try {
        const ready = ready_player()
        void ready.unlock().then(() => ready.preload(instant)).catch(() => {})
    } catch { /* No Web Audio: see play_sfx. */ }
}

export function play_sfx(cue: CueName) {
    // Browsers keep audio locked until the first click or key press; a hover before that stays silent.
    if (!sound_enabled() || navigator.userActivation?.hasBeenActive === false) return
    try {
        return ready_player().play(cue)
    } catch { /* No Web Audio: sound only repeats visible feedback, so the action carries on without it. */ }
}

/** Cue for a click on `target`; null stays silent (checkboxes, radios and selects speak on `change`). */
export function click_cue(target: Element): CueName | null {
    const control = target.closest("button, a[href], summary, input[type=\"button\"], input[type=\"submit\"]")
    if (!control) return null
    if (control.getAttribute("aria-disabled") === "true") return "blocked"
    if (control.matches("summary")) return control.parentElement?.hasAttribute("open") ? "close" : "open"
    const pressed = control.getAttribute("aria-pressed")
    if (pressed) return pressed === "true" ? "toggle-off" : "toggle-on"
    if (control.getAttribute("aria-selected") === "true") return "deselect"
    if (control.matches("[type=\"reset\"]")) return "cancel"
    if (control.matches(".arrow")) return "swipe"
    if (control.matches("#head_exit, .desk_wbox_tab_close, .desk_dialog_close")) return "close"
    if (control.matches("#head_new")) return "open"
    if (control.matches("#head_mini")) return "collapse"
    if (control.matches("#head_full")) return "expand"
    if (control.matches("[data-copy]")) return "copy"
    return control.matches("a") ? "forward" : "press"
}

export function init_sfx(): void {
    const root = document.documentElement
    let chosen_theme = ""
    // Capture phase, so a handler that stops propagation does not silence its control. Scripted events are ignored.
    const on = (type: string, handle: (target: Element) => void): void => {
        document.addEventListener(type, event => { if (event.isTrusted) handle(event.target as Element) }, true)
    }
    // Registered first, so the first click or key press has audio running before any cue asks for it.
    on("pointerdown", warm_sfx)
    on("keydown", warm_sfx)
    const controls = "button, a[href], summary, label, [role=\"tab\"], [role=\"menuitem\"], [role=\"treeitem\"]"
    const fields = "input:not([type=\"password\"], [type=\"checkbox\"], [type=\"radio\"], [type=\"range\"]), textarea, [contenteditable=\"true\"]"
    const draggable = ".desk_wbox_head, .desk_wbox_tab, .desk_gap"
    document.addEventListener("click", event => {
        if (!event.isTrusted) return
        const cue = click_cue(event.target as Element)
        // A pointer already spoke "press" on the way down; detail 0 is keyboard activation.
        if (cue && !(cue === "press" && event.detail)) play_sfx(cue)
    }, true)
    let hovered: Element | null = null
    document.addEventListener("pointerover", event => {
        const control = (event.target as Element).closest(controls)
        if (event.pointerType === "mouse" && control && control !== hovered) play_sfx("hover")
        hovered = control
    }, true)
    let start: { x: number, y: number, target: Element } | null = null, dragging = false, hold = 0
    document.addEventListener("pointerdown", event => {
        const target = event.target as Element
        start = { x: event.clientX, y: event.clientY, target }
        if (!target.closest(controls)) return
        play_sfx("press")
        hold = window.setTimeout(() => play_sfx("long-press"), 600)
    }, true)
    document.addEventListener("pointermove", event => {
        if (!start || dragging || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8) return
        clearTimeout(hold)
        if (event.buttons && start.target.closest(draggable)) { dragging = true; play_sfx("drag-start") }
    }, true)
    const release = (event: PointerEvent): void => {
        clearTimeout(hold)
        if (dragging) play_sfx(start?.target.closest(".desk_gap") ? "snap" : "drop")
        else if (start && event.pointerType === "touch" && Math.abs(event.clientX - start.x) > 60) play_sfx("swipe")
        else if (start?.target.closest(controls)) play_sfx("release")
        start = null
        dragging = false
    }
    document.addEventListener("pointerup", release, true)
    document.addEventListener("pointercancel", () => { clearTimeout(hold); start = null; dragging = false }, true)
    document.addEventListener("keydown", event => {
        const key = event.key.toLowerCase(), command = event.ctrlKey || event.metaKey
        const typing = (event.target as Element).matches?.(fields)
        if (command && key === "z") play_sfx(event.shiftKey ? "redo" : "undo")
        else if (command && key === "y") play_sfx("redo")
        else if (command && key === "s") play_sfx("checkpoint")
        else if (key === "escape") play_sfx("cancel")
        else if (key === "mediatracknext") play_sfx("skip-next")
        else if (key === "mediatrackprevious") play_sfx("skip-previous")
        else if (typing && !command && (key.length === 1 || key === "backspace" || key === "delete" || key === "enter")) play_sfx("typing")
    }, true)
    on("dblclick", () => play_sfx("double-click"))
    on("focusin", target => { if (target.matches(":focus-visible")) play_sfx("focus") })
    on("submit", target => play_sfx(target.querySelector("textarea") ? "send" : "start"))
    on("invalid", () => play_sfx("warning"))
    document.addEventListener("dragend", event => { if (event.isTrusted && event.dataTransfer?.dropEffect === "none") play_sfx("invalid-drop") }, true)
    // Media events are the browser's own, fired after a user action or playback.
    for (const [type, cue] of [["play", "play"], ["pause", "pause"], ["seeked", "seek"], ["volumechange", "volume-change"], ["ended", "complete"], ["error", "error"]] as const) on(type, target => { if (target instanceof HTMLMediaElement) play_sfx(cue) })
    for (const [type, cue] of [["jazu:incoming-message", "receive"], ["jazu:conversation-open", "open"], ["jazu:map-connect", "snap"], ["jazu:download-error", "error"], ["jazu:native:error", "error"]] as const) document.addEventListener(type, () => play_sfx(cue), true)
    document.addEventListener("jazu:sfx", event => play_sfx((event as CustomEvent<CueName>).detail))
    window.addEventListener("online", () => play_sfx("connect"))
    window.addEventListener("offline", () => play_sfx("disconnect"))
    document.addEventListener("visibilitychange", () => { if (!document.hidden) play_sfx("wake") })
    // One loading loop while anything on the page says it is busy.
    let busy: ReturnType<typeof play_sfx> = null
    new MutationObserver(() => {
        const waiting = !!document.querySelector("[aria-busy=\"true\"]")
        if (waiting && !busy) busy = play_sfx("loading")
        else if (!waiting && busy) { busy.stop(); busy = null }
    }).observe(root, { attributes: true, subtree: true, attributeFilter: ["aria-busy"] })
    on("change", target => {
        const input = target as HTMLInputElement
        if (input.name === "theme_audio") {
            const enabled = input.value === "audio"
            if (!enabled) player?.stopAll()
            save_sound(enabled)
            if (enabled) { warm_sfx(); play_sfx("toggle-on") }
        } else if (input.name === "theme_name") chosen_theme = input.value
        else if (input.type === "checkbox") play_sfx(input.checked ? "check" : "uncheck")
        else if (input.type === "radio" || input.type === "range" || input.tagName === "SELECT") play_sfx("select")
    })
    on("copy", () => play_sfx("copy"))
    on("cut", () => play_sfx("copy"))
    on("paste", () => play_sfx("paste"))
    on("dragstart", () => play_sfx("drag-start"))
    on("drop", () => play_sfx("drop"))
    // A picked theme greets in its own pack, once its stylesheet is in and <html> names it.
    new MutationObserver(() => {
        active_pack = null
        if (root.dataset.theme && player) warm_sfx()
        if (!chosen_theme || root.dataset.theme !== chosen_theme) return
        chosen_theme = ""
        play_sfx("wake")
    }).observe(root, { attributes: true, attributeFilter: ["data-theme"] })
}
