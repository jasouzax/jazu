/** Menu eligibility derives from the active resource, independently of the route. */
import { state, text } from "../index.ts"
import { active_compute } from "./computes.ts"
import { selected_directory, filesystem_initialized } from "../fs/opfs.ts"
import { resolve } from "../fs/vfs.ts"
import { on_owner_link } from "../server/owner.ts"
import { menu_order, menu_visible } from "../../shared/desk/menus.ts"
import { version_icon } from "./version/icon.ts"
import { selected_project } from "./projects.ts"

const order: readonly string[] = menu_order
export function menu_kind(path: string, name = ""): string {
    if (path === "site:pages") return "sites"
    // Plugin menus are always available; only the People plugin takes the built-in People position.
    if (path.startsWith("plugin:")) return path === "plugin:people" ? "people" : path
    if (path.startsWith("im:")) return "rooms"
    if (path === "desk:computes") return "computes"
    if (path.startsWith("file:")) return "files"
    if (path === "server:sessions") return "sessions"
    if (path === "desk:windows") return "windows"
    if (path === "desk:conversion") return "options"
    if (path === "desk:versions") return "versions"
    if (path === "desk:people") return "people"
    if (path === "desk:overview") return "overview"
    if (/overview|概要/i.test(name)) return "overview"
    if (/versions|バージョン/i.test(name) || /\/_\/log$/.test(path)) return "versions"
    if (/people/i.test(name)) return "people"
    return name.toLowerCase()
}
export function init_context_menus(desk: HTMLElement): () => void {
    const abort = new AbortController(), signal = abort.signal, side = desk.querySelector(".desk_side")!, tabs = side.querySelector(".desk_side_tabs_ul")!
    let frame = 0, git_directory = "", git_compute = "", has_git = false, revision = 0
    const refresh = () => {
        frame = 0
        const site_path = desk.querySelector<HTMLElement>(".desk_site_map")?.dataset.sitePath || "/", compute = active_compute()
        const directory = selected_directory() || "/"
        if (directory !== git_directory || compute.id !== git_compute) {
            git_directory = directory; git_compute = compute.id; has_git = false
            const mine = ++revision
            void filesystem_initialized().then(() => resolve(directory)).then(async node => {
                const handle = node?.handle as { getDirectoryHandle?: (name: string) => Promise<unknown> } | undefined
                let found = !!node?.children?.some(child => child.name === ".git")
                if (!found && handle?.getDirectoryHandle) { try { await handle.getDirectoryHandle(".git"); found = true } catch {} }
                if (mine === revision && !signal.aborted && found !== has_git) { has_git = found; schedule() }
            }).catch(() => {})
        }
        const list = [...tabs.children] as HTMLElement[]
        for (const item of list) {
            const toggle = item.querySelector<HTMLDetailsElement>(".desk_side_tabs_drop")
            if (!toggle) continue
            const path = toggle.dataset.path || "", panel = [...side.querySelectorAll<HTMLElement>(":scope > .desk_side_page")].find(panel => panel.dataset.path === path)
            const kind = menu_kind(path, panel?.dataset.menuName || toggle.querySelector("summary")?.textContent?.trim())
            item.dataset.menuKind = kind
            if (kind === "versions") {
                const summary = toggle.querySelector("summary")!
                if (!summary.querySelector("[data-version-icon]")) {
                    for (const icon of summary.querySelectorAll(':scope > [aria-hidden="true"], :scope > .list_drop_icon, :scope > .desk_menu_tab_icon')) icon.remove()
                    summary.prepend(version_icon())
                }
            }
            const label = toggle.querySelector<HTMLElement>(".desk_menu_tab_name"), translated = text(`site_${kind === "sites" ? "menu" : kind}`)
            if (label && order.includes(kind) && label.textContent !== translated) label.textContent = translated
            const project = selected_project(directory, compute.id)
            const public_repository = !project && [...side.querySelectorAll<HTMLElement>("[data-version-url]")].find(panel => directory === `/srv/projects/${new URL(panel.dataset.versionUrl!).pathname.split("/")[1]}`)
            const visible = menu_visible(kind, { site: site_path, compute: compute.kind, repository: (has_git || !!project) && (path === "desk:versions" ? !public_repository : panel === public_repository), sessions: compute.sessions, windows: state.windows.length, authorized: panel?.dataset.authorized === "true", options: !!state.focused && !state.focused.minimized && !state.focused.hidden && toggle.dataset.hasOptions === "true" })
            item.hidden = !visible
            if (!visible && toggle.open) { toggle.open = false; const sites = tabs.querySelector<HTMLDetailsElement>('[data-path="site:pages"]'); if (sites) sites.open = true }
        }
        const sorted = [...list].sort((a, b) => (order.indexOf(a.dataset.menuKind!) < 0 ? 20 : order.indexOf(a.dataset.menuKind!)) - (order.indexOf(b.dataset.menuKind!) < 0 ? 20 : order.indexOf(b.dataset.menuKind!)))
        if (sorted.some((item, index) => item !== list[index])) tabs.append(...sorted)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(refresh) }
    for (const event of ["jazu:desk:change", "jazu:files:selection", "jazu:fs:changed", "jazu:compute-selected", "jazu:site-selected", "jazu:auth"]) document.addEventListener(event, schedule, { signal })
    for (const event of ["jazu:fs", "jazu:fs:changed"]) document.addEventListener(event, () => { git_directory = ""; schedule() }, { signal })
    const observer = new MutationObserver(schedule); observer.observe(tabs, { childList: true })
    const release = on_owner_link(schedule)
    refresh()
    return () => { abort.abort(); observer.disconnect(); release(); cancelAnimationFrame(frame) }
}
