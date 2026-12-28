import { capture_boot_skeleton, start_signature_intro } from "./loading.ts"

// Returning after canonical navigation avoids treating a normal redirect as an uncaught error.
function boot(): void {
    const root = document.documentElement
    // A page served at its directory URL without the trailing slash ("/demo/jazu/projects") would resolve every
    // relative URL one level too high. Servers normally redirect; this covers the ones that do not. The page's own
    // canonical path tells a directory URL apart from a dynamic route that merely falls back to this page.
    const path = location.pathname, last = path.slice(path.lastIndexOf("/") + 1)
    if (/^https?:$/.test(location.protocol) && last && !last.includes(".")) {
        const depth = (document.querySelector<HTMLMetaElement>('meta[name="jazu-root"]')?.content ?? "").split("../").length - 1
        const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
        const own = canonical && URL.canParse(canonical) ? new URL(canonical).pathname.replace(/\/$/, "") : ""
        if (depth === 0 || (own && path.endsWith(own))) { location.replace(path + "/" + location.search + location.hash); return }
    }
    // Learn where the site lives before anything can change the address bar. Pages are relative to their own
    // directory, so the root is the jazu-root prefix resolved against the page that was actually loaded.
    try { root.dataset.siteRoot = new URL(document.querySelector<HTMLMetaElement>('meta[name="jazu-root"]')?.content || "./", location.href).href } catch {}
    // Every page link names index.html so file:// works; over http(s) the address bar shows the directory instead.
    try { if (/^https?:$/.test(location.protocol) && /\/index\.html$/i.test(location.pathname)) history.replaceState(history.state, "", location.pathname.replace(/index\.html$/i, "") + location.search + location.hash) } catch {}
    root.classList.add("js")
    root.dataset.skeleton = "loading"
    root.dataset.signatureIntro = ""
    const skeleton_observer = new MutationObserver(() => {
        if (!document.querySelector(".site_foot")) return
        skeleton_observer.disconnect()
        capture_boot_skeleton()
        start_signature_intro()
    })
    // A locked page has no footer until authentication. Do not capture a stale boot overlay when it is restored later.
    if (!root.hasAttribute("data-host-login-gate")) skeleton_observer.observe(document.documentElement, { childList: true, subtree: true })
    const boot_window = window as Window & { jazu_boot_css?: Promise<void> }
    boot_window.jazu_boot_css = new Promise<void>(done => {
        // Fail-open only after a very long wait: on 3G the bundle alone can take well over 12s, and revealing earlier shows a half-styled page.
        const timer = setTimeout(done, 45000)
        document.addEventListener("load", event => {
            const link = event.target
            if (!(link instanceof HTMLLinkElement)) return
            if (link.hasAttribute("data-page-media")) link.media = link.dataset.pageMedia ?? "all"
            if (link.id !== "theme_css") return
            // Activated after the runtime captures the neutral layout.
            link.dataset.loaded = "true"
            clearTimeout(timer)
            done()
        }, true)
        document.addEventListener("error", event => {
            const link = event.target
            if (link instanceof HTMLLinkElement && link.id === "theme_css") {
                link.dataset.failed = "true"
                clearTimeout(timer)
                done()
            }
        }, true)
    })
    try {
        const mode = localStorage.getItem("jazu_mode")
        if (mode && ["auto", "light", "dark"].includes(mode)) root.dataset.mode = mode
        if (!sessionStorage.getItem("jazu_intro")) {
            sessionStorage.setItem("jazu_intro", "1")
            root.classList.add("intro")
        }
    } catch {}
    setTimeout(() => root.classList.remove("intro"), 1500)
    // Fail open if a runtime or stylesheet is unavailable, including restrictive
    // extensions. The inline layout remains usable with readable system fonts.
    const boot_fail_timer = setTimeout(() => {
        if (!root.classList.contains("theme_ready")) {
            document.getElementById("loading_overlay")?.remove()
            delete root.dataset.signatureIntro
            delete root.dataset.skeleton
            const main = document.getElementById("main-content")
            if (main) { main.inert = false; main.setAttribute("aria-busy", "false") }
        }
    }, 45000)

    // Once boot succeeds, its safety timer must not clear a later theme skeleton.
    document.addEventListener("jazu:background-ready", () => clearTimeout(boot_fail_timer), { once: true })
}
boot()
