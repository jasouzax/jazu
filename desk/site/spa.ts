import { init_reveal, update_tab_spy } from "./scroll.ts"
import { prepare_navigation } from "./navigation.ts"
import { sync_theme_radios } from "./menus.ts"
import { preserve_site_desk } from "../index.ts"
import { deserialize, to_dom, type serialized_node } from "../../shared/vnode/vnode.tsx"
import { site_url, site_page_path, link_url, site_root, is_file_site } from "./root.ts"
import { dist_connected } from "./dist.ts"
import { draft_payload, draft_epoch } from "./drafts.ts"
import { content_source } from './footer.ts'
import { default_shape, record_shape, show_shape, stored_shape, begin_loading, finish_loading, cancel_page_loading, mark_media_loading, wipe_page, page_signature, motion_reduced, reveal_login_page } from "./loading.ts"

type page_payload = {
    source_node?: string
    path: string
    lang?: string
    loading?: string
    title: string
    header: serialized_node
    main: serialized_node
    footer?: serialized_node
    body_class: string
    print_default?: string
    styles?: { href: string, media: string }[]
    layout_style?: string
    theme_styles?: Record<string, string>
    dir?: string
    head?: serialized_node
}

export function should_intercept(event: MouseEvent, link: HTMLAnchorElement): boolean {
    if (event.defaultPrevented) return false
    if (event.button !== 0) return false
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
    if (link.target && link.target !== "_self") return false
    if (link.hasAttribute("download")) return false
    // Over file:// the SPA only runs once the dist folder is connected, because only then can the payloads be fetched.
    const connected_file = link.protocol === "file:" && dist_connected() && link.href.startsWith(site_root())
    if (!/^https?:$/.test(link.protocol) && !connected_file) return false
    if (link.origin !== location.origin) return false
    // files (pdf, images, the .json payloads themselves) are real downloads, not pages
    if (/\.[a-z0-9]{2,5}$/i.test(link.pathname) && !/\.html$/i.test(link.pathname)) return false
    if (/^\/api(?:\/|$)/.test(site_page_path(link.pathname))) return false
    return !(site_page_path(link.pathname) === site_page_path(location.pathname) && link.search === location.search && (link.hash || link.href.endsWith("#")))
}

export function json_url(url: URL): string {
    const path = url.pathname.replace(/\/index\.html$/i, "/").replace(/\.html$/i, "").replace(/\/$/, "")
    return `${path}/index.json${url.search}`
}

async function fetch_payload(url: URL, controller: AbortController): Promise<page_payload | null> {
    if (draft_payload) return await draft_payload(url) as page_payload | null
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
        const response = await fetch(json_url(url), { signal: controller.signal, cache: "no-store", priority: "high" })
        if (!response.ok) return null
        const payload = await response.json() as page_payload
        return typeof payload.title === "string" && typeof payload.body_class === "string" &&
            Array.isArray(payload.header) && Array.isArray(payload.main) ? payload : null
    } catch {
        return null
    } finally {
        clearTimeout(timer)
    }
}

function announce(title: string): void {
    let region = document.getElementById("spa_live")
    if (!region) {
        region = document.createElement("div")
        region.id = "spa_live"
        region.className = "visually_hidden"
        region.setAttribute("aria-live", "polite")
        document.body.append(region)
    }
    region.textContent = title
}

function swap_page_styles(styles: { href: string, media: string }[]): Promise<unknown[]> {
    const current = [...document.head.querySelectorAll<HTMLLinkElement>("link[data-page-css]")]
    const pending: Promise<void>[] = []
    for (const link of current) {
        if (!styles.some(style => link_url(link) === site_url(style.href))) link.remove()
    }
    for (const style of styles) {
        if (current.some(link => link_url(link) === site_url(style.href))) continue
        const link = document.createElement("link")
        link.rel = "stylesheet"
        link.href = site_url(style.href)
        if (style.media) link.media = style.media
        link.dataset.pageCss = ""
        pending.push(new Promise<void>(done => {
            link.onload = () => done()
            link.onerror = () => done()
            setTimeout(done, 4000)
        }))
        document.head.append(link)
    }
    return Promise.all(pending)
}

let shared_styles_revision = 0
/** A content rebuild can change expertise selectors and theme/font assets too. */
function swap_shared_styles(payload: page_payload): Promise<unknown[]> {
    const revision = ++shared_styles_revision, theme = document.documentElement.dataset.theme || "default"
    const replace = (id: string, href: string | undefined, theme_name?: string): Promise<void> => {
        const previous = id === "theme_css" ? [...document.querySelectorAll<HTMLLinkElement>("link[data-theme-css]")].find(link => link.dataset.themeCss === theme_name) || document.getElementById(id) : document.getElementById(id)
        if (!href) return Promise.resolve()
        href = site_url(href)
        if (previous?.dataset.sharedHref === href || (previous instanceof HTMLLinkElement && link_url(previous) === href)) return Promise.resolve()
        return new Promise(done => {
            const link = document.createElement("link")
            link.rel = "stylesheet"; link.href = href; link.media = "all"; link.dataset.sharedHref = href
            if (theme_name) link.dataset.themeCss = theme_name
            const cancel = () => { clearTimeout(timer); link.remove(); done() }
            const timer = setTimeout(cancel, 20000)
            link.onerror = cancel
            link.onload = () => {
                if (revision !== shared_styles_revision || theme_name && document.documentElement.dataset.theme !== theme_name) { cancel(); return }
                clearTimeout(timer); link.media = "all"; previous?.remove(); link.id = id; done()
            }
            document.head.append(link)
        })
    }
    return Promise.all([replace("layout_css", payload.layout_style), replace("theme_css", payload.theme_styles?.[theme], theme)])
}

function swap_header(tree: serialized_node): void {
    const menu_open = document.getElementById("head_menu")?.hasAttribute("open") ?? false
    const header = document.getElementById("head")!
    const signature = document.getElementById("head_signature")!
    const tray = document.getElementById("head_tray")!
    const next = to_dom(deserialize(tree)) as HTMLElement
    next.querySelector("#head_menu")?.toggleAttribute("open", menu_open && !matchMedia("(orientation: portrait)").matches)
    // Keep the SVG attached to the same header. Moving it into a replacement
    // header would restart the signature's SMIL timeline in some browsers.
    for (const child of Array.from(header.childNodes)) if (child !== signature && child !== tray) child.remove()
    let before_signature = true
    for (const child of Array.from(next.childNodes)) {
        if (child instanceof HTMLElement && child.id === "head_signature") {
            for (const attr of Array.from(child.attributes)) signature.setAttribute(attr.name, attr.value)
            before_signature = false
        } else if (child instanceof HTMLElement && child.id === "head_tray") {
            tray.replaceChildren(...Array.from(child.childNodes))
            header.append(tray)
        } else if (before_signature) header.insertBefore(child, signature)
        else header.append(child)
    }
}

const perf_on = (): boolean => { try { return location.search.includes("perf") || !!localStorage.getItem("jazu_perf") } catch { return false } }
// With ?perf (or localStorage.jazu_perf) every phase of a page swap slower than 20ms is logged by name.
function timed<T>(name: string, run: () => T): T {
    if (!perf_on()) return run()
    const started = performance.now(), result = run(), took = performance.now() - started
    if (took > 20) console.warn(`[perf] ${name} ${Math.round(took)}ms`)
    return result
}

function swap_page(payload: page_payload, prepared?: Node, retain_desk = true): Promise<unknown[]> {
    // Capture at swap time so browsing another Sites row during the download keeps that focus.
    const focused = document.activeElement as HTMLElement | null
    const sites_focus = focused?.closest('.desk_side_page[data-path="site:pages"]')
        ? focused.closest<HTMLElement>('.desk_side_item')?.dataset.entryId : undefined
    document.title = payload.title
    // switching language swaps the page without a reload: keep <html lang> (fonts, hyphenation, screen readers) and the spinner label in step
    if (payload.loading) document.documentElement.dataset.loading = payload.loading
    if (payload.lang) document.documentElement.lang = payload.lang
    if (payload.dir) document.documentElement.dir = payload.dir
    if (payload.print_default) document.documentElement.dataset.printDefault = payload.print_default
    else delete document.documentElement.dataset.printDefault
    // description, canonical, hreflang, Open Graph, Twitter and JSON-LD carry data-seo: swap exactly those so a shared or bookmarked URL stays accurate
    if (payload.head !== undefined) {
        for (const node of document.head.querySelectorAll("[data-seo]")) node.remove()
        document.head.append(to_dom(deserialize(payload.head)))
    }
    document.body.className = payload.body_class
    const styles = Promise.all([swap_page_styles(payload.styles ?? []), swap_shared_styles(payload)])
    timed("swap_header", () => swap_header(payload.header))
    const next_main = prepared ?? to_dom(deserialize(payload.main))
    if (retain_desk) timed("preserve_site_desk", () => preserve_site_desk(next_main))
    timed("replaceChildren", () => document.getElementById("main-content")!.replaceChildren(next_main))
    if (sites_focus && document.getElementById("head_menu")?.hasAttribute("open")) {
        const row = [...document.querySelectorAll<HTMLElement>('.desk_side_page[data-path="site:pages"] .desk_side_item')]
            .find(row => row.dataset.entryId === sites_focus)
        row?.querySelector<HTMLElement>(focused?.matches('a') ? 'summary a[href]' : 'summary')?.focus({ preventScroll: true })
    }
    if (payload.footer !== undefined) {
        const footer = to_dom(deserialize(payload.footer)), previous = document.querySelector(".site_foot")
        if (previous) previous.replaceWith(footer); else document.body.append(footer)
    }
    timed("sync_theme_radios", sync_theme_radios)
    content_source(payload.source_node)
    // Page scripts (desk, header, expertise...) start after the new page has had a chance to paint.
    requestAnimationFrame(() => setTimeout(() => document.dispatchEvent(new Event("jazu:page"))))
    return styles
}

/** Bypass public SPA caches after host authentication; the existing background stays mounted. */
export async function unlock_host_page(authorized: () => boolean): Promise<void> {
    const payload = await fetch_payload(new URL(location.href), new AbortController())
    if (!payload) throw new Error("Could not load the signed-in page; please try again")
    if (!authorized()) return
    await swap_page(payload, undefined, false)
    if (!authorized()) { document.getElementById("main-content")?.replaceChildren(); return }
    for (const element of document.querySelectorAll<HTMLElement>("#head, #main-content")) { element.hidden = false; element.inert = false; element.removeAttribute("aria-hidden") }
    document.documentElement.removeAttribute("data-host-login-gate")
    await reveal_login_page()
    document.getElementById("main-content")?.focus({ preventScroll: true })
}

// file:// cannot change the path with pushState, so there the history lives in the hash ("#!/projects/x").
const hash_history = is_file_site()
const initial_url = new URL(location.href.split("#")[0]!)
const location_key = (): string => hash_history ? (location.hash.startsWith("#!/") ? location.hash : "") : location.pathname + location.search
const page_key = (url: URL): string => hash_history ? `#!${site_page_path(url.pathname)}` : url.pathname + url.search
function location_page(): URL {
    if (!hash_history) return new URL(location.href)
    if (!location.hash.startsWith("#!/")) return new URL(initial_url)
    const path = location.hash.slice(2)
    return new URL(site_url(path === "/" ? "/index.html" : `${path}/index.html`))
}
/** A directory URL cannot be opened from file://, so a hard navigation there names the page file. */
function page_href(url: URL): string {
    const next = new URL(url.href)
    if (hash_history && next.pathname.endsWith("/")) next.pathname += "index.html"
    return next.href
}
let current_path = location_key()

// Search edits the current page's query without replacing its DOM. Keep the
// router in sync so the next fragment navigation does not reload that page.
export function replace_page_url(url: URL): void {
    try { history.replaceState(history.state, "", url) } catch { /* file:// refuses path changes */ }
    current_path = hash_history ? current_path : url.pathname + url.search
}

function scroll_to_hash(hash: string, behavior: ScrollBehavior = "instant"): void {
    let id = hash.slice(1)
    try { id = decodeURIComponent(id) } catch { /* malformed fragments remain literal IDs */ }
    const target = id ? document.getElementById(id) : null
    if (target) target.scrollIntoView({ behavior })
    else scrollTo({ left: 0, top: 0, behavior })
}

let navigation = 0
let cancel_navigation = (): void => {}
const delay = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms))

function transition_names(active: boolean): void {
    document.documentElement.toggleAttribute("data-spa-transition", active)
    Array.from(document.querySelectorAll<HTMLElement>("#head_tray > *"), (child, index) => {
        if (active) child.style.viewTransitionName = `spa-tray-${index}`
        else child.style.removeProperty("view-transition-name")
    })
}

/** Pages are linked as ".../index.html" so file:// works; the address bar shows the directory. */
function hide_index(url: URL): URL {
    const next = new URL(url.href)
    next.pathname = next.pathname.replace(/index\.html$/i, "")
    return next
}

// The destination's trail is known from its URL, so show it before the payload arrives.
// Reuse the current names for shared ancestors and the clicked link's text for the leaf.
// After 140ms without a payload, show the destination's remembered layout (or a generic one on a first visit).
function preview_page(url: URL, label?: string): { show: () => void, stop: () => Promise<void>, restore: () => void } {
    const path = document.getElementById("head_path")
    let undo: (() => void) | undefined, remove: (() => void) | undefined, shown_at = 0
    if (path && url.pathname !== current_path.split("?")[0]) {
        const before = Array.from(path.childNodes)
        const known = new Map(Array.from(path.querySelectorAll<HTMLAnchorElement>(":scope > a"), link => [site_page_path(new URL(link.href).pathname).replace(/\/$/, ""), link.textContent!.trim()]))
        const parts = site_page_path(url.pathname).replace(/(index)?\.html$/, "").split("/").filter(Boolean)
        const language = [...document.querySelectorAll<HTMLAnchorElement>('a[hreflang]')].some(link => link.hreflang === parts[0]) ? parts.shift() : undefined
        const nodes: Node[] = []
        parts.forEach((part, index) => {
            if (index) { const separator = document.createElement("span"); separator.className = "crumb"; separator.setAttribute("aria-hidden", "true"); separator.textContent = "›"; nodes.push(separator) }
            const link = document.createElement("a"), href = (language ? "/" + language : "") + "/" + parts.slice(0, index + 1).join("/")
            link.href = site_url(href + "/")
            const existing = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].find(candidate => site_page_path(new URL(candidate.href).pathname).replace(/\/(?:index\.html)?$/, "") === href && candidate.textContent?.trim())
            const clone = existing?.cloneNode(true) as HTMLElement | undefined; clone?.querySelectorAll('[aria-hidden="true"], .list_drop_icon').forEach(icon => icon.remove())
            link.textContent = known.get(href) ?? clone?.textContent?.trim() ?? (index === parts.length - 1 && label ? label : decodeURIComponent(part).replace(/[-_]+/g, " "))
            if (index === parts.length - 1) link.setAttribute("aria-current", "page")
            nodes.push(link)
        })
        path.replaceChildren(...nodes)
        undo = () => path.replaceChildren(...before)
    }
    const show = (): void => { if (remove) return; shown_at = performance.now(); remove = show_shape(stored_shape(url.pathname) ?? default_shape()) }
    const hide = (): void => { remove?.(); remove = undefined }
    // A skeleton that appears and vanishes within a frame or two reads as a flicker: once shown, keep it ~300ms.
    const stop = async (): Promise<void> => {
        if (remove && !motion_reduced()) await new Promise<void>(done => setTimeout(done, Math.max(0, 300 - (performance.now() - shown_at))))
        hide()
    }
    return { show, stop, restore: () => { hide(); undo?.() } }
}

// Hovering or touching a link starts the download early, so the click often finds the page ready.
const prefetched = new Map<string, { at: number, payload: Promise<page_payload | null> }>()
function prefetch(link: HTMLAnchorElement): void {
    const url = new URL(link.href)
    if (url.origin !== location.origin || url.pathname === location.pathname || link.target || link.hasAttribute("download")) return
    if (draft_payload) return
    const key = `${draft_epoch}:${json_url(url)}`, found = prefetched.get(key)
    if (found && Date.now() - found.at < 30000) return
    prefetched.set(key, { at: Date.now(), payload: fetch_payload(url, new AbortController()) })
    for (const [old, entry] of prefetched) if (Date.now() - entry.at > 30000) prefetched.delete(old)
}
// The last 3 pages come back instantly (and are refreshed in the background), so going back and forth has no download.
const recent = new Map<string, { at: number, payload: page_payload }>()
function remember(key: string, payload: page_payload | null): page_payload | null {
    if (!payload) return null
    recent.delete(key)
    recent.set(key, { at: Date.now(), payload })
    while (recent.size > 3) recent.delete(recent.keys().next().value!)
    return payload
}
function take_payload(url: URL, controller: AbortController): Promise<page_payload | null> {
    if (draft_payload) return fetch_payload(url, controller)
    const key = `${draft_epoch}:${json_url(url)}`, found = prefetched.get(key), cached = recent.get(key)
    prefetched.delete(key)
    if (cached && Date.now() - cached.at < 300000) {
        void fetch_payload(url, new AbortController()).then(payload => remember(key, payload))
        return Promise.resolve(cached.payload)
    }
    const request = found && Date.now() - found.at < 30000 ? found.payload.then(payload => payload ?? fetch_payload(url, controller)) : fetch_payload(url, controller)
    return request.then(payload => remember(key, payload))
}

export async function navigate(target: URL, push: boolean, position?: [number, number]): Promise<void> {
    const url = hide_index(target)
    const mine = ++navigation
    cancel_navigation()
    // Feedback first: breadcrumbs and skeleton must not wait for guards (a pending save can take seconds).
    const label = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]")).find(link => link.href === url.href)?.textContent?.trim()
    const preview = preview_page(url, label && label.length < 40 ? label : undefined)
    cancel_navigation = () => preview.restore()
    if (!await prepare_navigation()) { if (mine === navigation) { preview.restore(); cancel_navigation = () => {}; if (!push) history.replaceState(history.state, "", current_path) } return }
    if (mine !== navigation) return
    if (matchMedia("(orientation: portrait)").matches) document.getElementById("head_menu")?.removeAttribute("open")
    const root = document.documentElement, controller = new AbortController(), signature = page_signature()
    let outgoing: ReturnType<typeof wipe_page> | undefined
    let incoming: ReturnType<typeof wipe_page> | undefined
    let transition: ViewTransition | undefined
    let loading = false, showing_signature = false, prepared: Node | undefined
    const show_signature = (): void => {
        if (showing_signature) return
        showing_signature = true
        void signature.show()
    }
    root.dataset.spa = ""
    cancel_navigation = () => {
        preview.restore()
        controller.abort()
        transition?.skipTransition()
        outgoing?.cancel()
        incoming?.cancel()
        signature.cancel()
        cancel_page_loading()
        transition_names(false)
        delete root.dataset.spa
    }
    const start_loading = (center = false): void => {
        loading = true
        if (center) show_signature()
        begin_loading("page")
    }
    const render = (payload: page_payload, paint = true): Promise<unknown> => {
        if (push) {
            history.replaceState({ ...history.state, jazu_scroll: [scrollX, scrollY] }, "")
            history.pushState({}, "", hash_history ? page_key(url) : url)
        }
        current_path = page_key(url)
        const styles = swap_page(payload, prepared)
        mark_media_loading(document.getElementById("main-content")!)
        if (position) scrollTo({ left: position[0], top: position[1], behavior: "instant" })
        else scroll_to_hash(url.hash)
        timed("init_reveal", init_reveal)
        timed("update_tab_spy", update_tab_spy)
        // Styles can introduce fonts; wait for them after the CSS has applied.
        // Don't hold the page for fonts or images: images and videos show their own placeholders and fade in.
        return styles.then(() => new Promise<void>(done => requestAnimationFrame(() => done())))
    }
    try {
        // 1. Wipe the old page away right now (0.5s) while the download runs in the background,
        //    so the wait is never spent staring at frozen old content.
        outgoing ??= wipe_page("out", 500)
        show_signature()
        let settled = false
        const pending = take_payload(url, controller)
        void pending.then(() => { settled = true }, () => { settled = true })
        await outgoing.finished
        if (mine !== navigation) return
        // 2. Still downloading: the wiped screen shows the destination's skeleton.
        if (!settled) preview.show()
        const payload = await pending
        if (mine !== navigation) return
        if (!payload) { cancel_navigation(); if (!draft_payload) location.assign(page_href(url)); return }
        // Build the new DOM while the skeleton shows, so the swap itself is short.
        prepared = to_dom(deserialize(payload.main))
        await preview.stop()
        if (mine !== navigation) return
        // 3. Swap behind the mask (the old wipe still hides the page), then wipe the new page in.
        const resources = render(payload)
        // Let cached images, styles and fonts settle without painting a skeleton. Slow resources get placeholders before the incoming wipe.
        const ready = await Promise.race([resources.then(() => true), delay(140).then(() => false)])
        if (mine !== navigation) return
        if (!ready) start_loading()
        outgoing.cancel()
        incoming = wipe_page("in", 350)
        void signature.finish()
        await Promise.all([incoming.finished, resources])
        if (mine !== navigation) return
        incoming.cancel()
        if (mine !== navigation) return
        await (loading ? finish_loading("page") : Promise.resolve())
        if (mine !== navigation) return
        delete root.dataset.spa
        cancel_navigation = () => {}
        announce(payload.title)
        setTimeout(() => {
            const record = () => { if (current_path.split("?")[0] === url.pathname) record_shape(url.pathname) }
            if (window.requestIdleCallback) window.requestIdleCallback(record, { timeout: 1000 })
            else record()
        }, 900)
        if (!document.activeElement?.closest('.desk_side') || !document.getElementById("head_menu")?.hasAttribute("open"))
            document.getElementById("main-content")!.focus({ preventScroll: true })
    } catch {
        if (mine !== navigation) return
        cancel_navigation()
        if (!draft_payload) location.assign(page_href(url))
    }
}

export function init_spa(): void {
    // Diagnostics: localStorage.jazu_perf = "1" (or ?perf) logs every main-thread block over 50ms, with the navigation phase it fell in.
    if (new URLSearchParams(location.search).has("perf") || localStorage.getItem("jazu_perf")) {
        new PerformanceObserver(list => { for (const task of list.getEntries()) console.warn(`[perf] long task ${Math.round(task.duration)}ms at ${Math.round(task.startTime)}ms`, task) }).observe({ entryTypes: ["longtask"] })
    }
    for (const type of ["pointerover", "touchstart", "focusin"]) document.addEventListener(type, event => {
        const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]")
        if (link) prefetch(link)
    }, { passive: true })
    // window.load can precede reveal: an early capture would be rejected and
    // never retried. Record the styled layout after boot/theme activation.
    document.addEventListener("jazu:background-ready", () => setTimeout(() => {
        const record = () => record_shape(location.pathname)
        if (window.requestIdleCallback) window.requestIdleCallback(record, { timeout: 1000 })
        else record()
    }, 1200))
    history.scrollRestoration = "manual"
    let scroll_timer = 0
    addEventListener("scroll", () => {
        if (scroll_timer || document.documentElement.hasAttribute("data-spa")) return
        scroll_timer = window.setTimeout(() => {
            scroll_timer = 0
            if (!document.documentElement.hasAttribute("data-spa"))
                history.replaceState({ ...history.state, jazu_scroll: [scrollX, scrollY] }, "")
        }, 500)
    }, { passive: true })
    document.addEventListener("click", event => {
        const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null
        if (!link || !should_intercept(event, link)) return
        event.preventDefault()
        void navigate(new URL(link.href), true)
    })
    // Native fragment links also fire popstate. Honor CSS scroll behavior for
    // those links; saved history positions and page swaps restore instantly.
    addEventListener("popstate", event => {
        // A fragment link inside a hash-history page is an anchor, not a page change.
        if (hash_history && location.hash && !location.hash.startsWith("#!/")) { scroll_to_hash(location.hash, "auto"); return }
        if (location_key() === current_path) {
            ++navigation
            cancel_navigation()
            const position = event.state?.jazu_scroll
            if (position) scrollTo({ left: position[0], top: position[1], behavior: "instant" })
            else scroll_to_hash(location.hash, "auto")
            return
        }
        void navigate(location_page(), false, event.state?.jazu_scroll)
    })
}
