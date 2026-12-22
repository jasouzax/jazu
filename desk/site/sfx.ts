/* Theme sound effects (https://uisfx.com, synthesized in the browser; no audio files).
   Owns which user action plays which cue. The pack is theme data (`--sfx-pack` in each theme XML) and the
   Sound/Mute choice belongs to the theme menu (menus.ts). Listens only: never changes the DOM or an event. */
import { createUISFX, packNames, type CueName, type PackName, type UISFXPlayer } from "uisfx"
import { sound_enabled, save_sound } from "./menus.ts"

const fallback_pack: PackName = "mechanical"
let player: UISFXPlayer | null = null

/** The active theme's pack. While a theme is loading there is none, so the previous one stays. */
function theme_pack(): PackName {
    const name = getComputedStyle(document.documentElement).getPropertyValue("--sfx-pack").trim() as PackName
    return packNames.includes(name) ? name : player?.getPack() ?? fallback_pack
}

export function play_sfx(cue: CueName): void {
    if (!sound_enabled()) return
    try {
        const pack = theme_pack()
        player ??= createUISFX({ pack, volume: 0.6 })
        player.setPack(pack)
        player.play(cue)
    } catch { /* No Web Audio: sound only repeats visible feedback, so the action carries on without it. */ }
}

/** Cue for a click on `target`; null stays silent (checkboxes, radios and selects speak on `change`). */
export function click_cue(target: Element): CueName | null {
    const control = target.closest("button, a[href], summary, input[type=\"button\"], input[type=\"submit\"]")
    if (!control) return null
    if (control.getAttribute("aria-disabled") === "true") return "blocked"
    if (control.matches("summary")) return control.parentElement?.hasAttribute("open") ? "close" : "open"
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
    on("click", target => {
        const cue = click_cue(target)
        if (cue) play_sfx(cue)
    })
    on("change", target => {
        const input = target as HTMLInputElement
        if (input.name === "theme_audio") {
            const enabled = input.value === "audio"
            if (!enabled) player?.stopAll()
            save_sound(enabled)
            if (enabled) play_sfx("toggle-on")
        } else if (input.name === "theme_name") chosen_theme = input.value
        else if (input.type === "checkbox") play_sfx(input.checked ? "toggle-on" : "toggle-off")
        else if (input.type === "radio" || input.type === "range" || input.tagName === "SELECT") play_sfx("select")
    })
    on("copy", () => play_sfx("copy"))
    on("cut", () => play_sfx("copy"))
    on("paste", () => play_sfx("paste"))
    on("dragstart", () => play_sfx("drag-start"))
    on("drop", () => play_sfx("drop"))
    // A picked theme greets in its own pack, once its stylesheet is in and <html> names it.
    new MutationObserver(() => {
        if (!chosen_theme || root.dataset.theme !== chosen_theme) return
        chosen_theme = ""
        play_sfx("wake")
    }).observe(root, { attributes: true, attributeFilter: ["data-theme"] })
}
