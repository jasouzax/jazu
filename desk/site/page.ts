import { init_filters, init_copy, init_chips, init_live_time, sync_theme_radios } from "./menus.ts"
import { init_scroll, init_reveal } from "./scroll.ts"
import { init_spa } from "./spa.ts"
import { init_expertise } from "./expertise.ts"
import { init_search } from "./search.ts"
import { init_sign } from "../work/sign.ts"
import { init_realtime } from "../work/realtime.ts"
import { init_notice_tray } from "./notice_tray.ts"
import { init_pwa } from "./pwa.ts"
import { init_connect_folder } from "../fs/personal.ts"
import { init_pager } from "./pager.ts"
import { bind_desk } from "../index.ts"
import { init_print } from "./print.ts"
import { init_note_media } from "../notes/player.ts"
import { begin_loading, finish_loading, boot_css_ready, wait_resources } from "./loading.ts"
import { init_header } from "./header.ts"
import { site_url, absolutize_document } from "./root.ts"
import { init_dist } from "./dist.ts"
import { init_sfx } from "./sfx.ts"
import { enable_isolation } from "./isolation.ts"
import { init_footer } from './footer.ts'
import { set_url_resolver } from "../../shared/vnode/vnode.tsx"

type theme_switch_api = {
    switch_theme(name: string, mode: string): Promise<void>
    switch_from_dom(): void
}

type theme_window = Window & { jazu_theme_switch?: theme_switch_api }

// Relative to the page that first loaded; resolved now, before any navigation can move the address bar.
const theme_switch_attribute = document.currentScript?.getAttribute("data-theme-switch") ?? ""
const theme_switch_url = theme_switch_attribute ? new URL(theme_switch_attribute, location.href).href : ""
set_url_resolver((attribute, value) => site_url(value, attribute))
absolutize_document()
let theme_switch_pending: Promise<theme_switch_api> | null = null

function load_theme_switch(): Promise<theme_switch_api> {
    const loaded = (window as theme_window).jazu_theme_switch
    if (loaded) return Promise.resolve(loaded)
    if (theme_switch_pending) return theme_switch_pending
    theme_switch_pending = new Promise<theme_switch_api>((done, fail) => {
        const script = document.createElement("script")
        const timer = setTimeout(() => { script.remove(); fail(new Error("theme switcher timed out")) }, 8000)
        script.src = theme_switch_url
        script.onload = () => { clearTimeout(timer); done((window as theme_window).jazu_theme_switch!) }
        script.onerror = () => { clearTimeout(timer); script.remove(); fail(new Error("theme switcher failed to load")) }
        document.head.append(script)
    }).catch(error => { theme_switch_pending = null; throw error })
    return theme_switch_pending
}

function stored_theme(): string | null {
    try {
        return localStorage.getItem("jazu_theme")
    } catch {
        return null
    }
}

init_filters()
init_copy()
init_chips()
init_live_time()
init_scroll()
init_reveal()
init_spa()
init_dist()
;(window as Window & { jazu_enable_isolation?: unknown }).jazu_enable_isolation = enable_isolation
init_expertise()
init_search()
init_sign()
init_notice_tray()
init_realtime()
init_pwa()
init_connect_folder()
init_pager()
bind_desk()
init_print()
init_note_media()
init_sfx()
sync_theme_radios()
init_header()
init_footer()

begin_loading("boot")
void (async () => {
    try {
        await boot_css_ready()
        const initial_css = document.getElementById("theme_css") as HTMLLinkElement | null
        if (initial_css) initial_css.media = "all"
        const theme = stored_theme()
        if (theme && theme !== document.documentElement.dataset.theme) {
            const api = await load_theme_switch()
            await api.switch_theme(theme, document.documentElement.dataset.mode ?? "auto")
        }
        sync_theme_radios()
        // Slow connections: wait for fonts and stylesheets for as long as the boot safety timer allows, so the reveal never shows half-styled content.
        await wait_resources(document, true, 10000)
    } finally {
        await finish_loading("boot")
    }
})().catch(() => {})

document.addEventListener("change", event => {
    if (!(event.target as HTMLElement).matches?.(".theme_radio")) return
    if ((event.target as HTMLInputElement).name === "theme_name") {
        const menu = (event.target as HTMLElement).closest<HTMLDetailsElement>("#head_theme")
        if (menu) menu.open = false
    }
    void load_theme_switch().then(api => api.switch_from_dom()).catch(() => { sync_theme_radios() })
})

document.addEventListener("click", event => {
    const label = (event.target as Element).closest<HTMLLabelElement>('#head_theme label[for^="theme_name_"]')
    const menu = label?.closest<HTMLDetailsElement>("#head_theme")
    // Also close when selecting the already active radio. Let label activation
    // finish first so hiding its input does not interrupt the native selection.
    if (menu) queueMicrotask(() => { menu.open = false })
})
