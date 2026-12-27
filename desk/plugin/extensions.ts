/* Runs the browser half of installed plugins: desk menus, windows, page component behaviour and calls to plugin services. */
import { state, new_window, focus_window, close_window, type desk_window } from "../index.ts"
import { render_window } from "../window/index.ts"
import { get_auth } from "../work/sign.ts"
import { command } from "../menu/sites.ts"
import { upload_file } from "../site/upload.ts"
import { plugin_registry } from "./loader.ts"
import { load_script } from "./script.ts"

export type Extension_API = {
    id: string
    lang: string
    signal: AbortSignal
    /** Call a method of the plugin's backend service (owner only). */
    call(method: string, params?: unknown): Promise<any>
    /** Send a file to the service; pass the returned id as params.upload. */
    upload(file: Blob): Promise<string>
    /** A side menu of the desk. A plugin called "people" replaces the built-in People menu. */
    menu(label: string): HTMLElement
    /** Show an element in a desk window. */
    window(title: string, body: HTMLElement, dispose?: () => void): void
}
type Extension = { mount?: (api: Extension_API) => void | (() => void), components?: Record<string, (element: HTMLElement, api: Extension_API) => void> }

export function init_extensions(desk: HTMLElement): () => void {
    const life = new AbortController()
    const mounted = new Map<string, { module: Extension, api: Extension_API, release(): void, private: boolean }>()
    const seen = new WeakSet<Element>()
    let generation = 0

    function mount(id: string, module: Extension, hidden: boolean): void {
        if (mounted.has(id) || life.signal.aborted) return
        const abort = new AbortController(), cleanup: (() => void)[] = [], windows = new Set<desk_window>()
        let panel: HTMLElement | undefined
        const api: Extension_API = {
            id, get lang() { return document.documentElement.lang }, signal: abort.signal,
            async call(method, params) { return (await command({ action: "plugin", path: "/", lang: "en", plugin: id, method, params })).value },
            upload: file => upload_file(input => command(input), file),
            menu(label) {
                if (panel) return panel
                const side = desk.querySelector(".desk_side")!, tabs = side.querySelector(".desk_side_tabs_ul")!
                // The tabs are icons only. A replacement People menu keeps the familiar glyph; other plugins get the window glyph.
                const replaced = id === "people" ? side.querySelector('.desk_side_tabs_drop[data-path="desk:people"]') : null
                const icon = replaced?.querySelector(".desk_menu_tab_icon")?.cloneNode(true) as HTMLElement | undefined ?? document.createElement("span")
                if (!replaced) { icon.className = "desk_menu_tab_icon desk_files_icon"; icon.textContent = state.data?.icons?.window || "" }
                icon.setAttribute("aria-hidden", "true")
                // Retain the original nodes and controllers, including their insertion positions.
                const originals = [replaced?.closest("li"), replaced ? side.querySelector('.desk_side_page[data-path="desk:people"]') : null]
                    .filter((node): node is HTMLElement => node instanceof HTMLElement)
                const restore = originals.map(node => {
                    const position = document.createComment(`plugin:${id}`)
                    node.replaceWith(position)
                    return () => position.replaceWith(node)
                })
                const item = document.createElement("li"), toggle = document.createElement("details"), summary = document.createElement("summary"), name = document.createElement("span")
                toggle.className = "desk_side_tabs_drop"; toggle.name = "desk_side_tab"; toggle.dataset.path = `plugin:${id}`
                name.className = "desk_menu_tab_name"; name.textContent = label; summary.title = label; summary.append(icon, name); toggle.append(summary); item.append(toggle); tabs.append(item)
                panel = document.createElement("div"); panel.className = "desk_side_page"; panel.dataset.path = `plugin:${id}`; panel.dataset.menuName = label; panel.dataset.authorized = "true"; panel.hidden = true
                side.append(panel)
                cleanup.push(() => {
                    item.remove(); panel!.remove()
                    restore.forEach(done => done())
                    document.dispatchEvent(new Event("jazu:desk:change"))
                })
                document.dispatchEvent(new Event("jazu:desk:change"))
                return panel
            },
            window(title, body, dispose) {
                if (desk.hasAttribute("data-fixed")) return
                const item = new_window()
                if (!item) return
                item.name = title; item.interacted = true; windows.add(item)
                item.native = { id: `plugin:${id}:${item.id}`, body, focus() {}, async close() { windows.delete(item); dispose?.() } }
                render_window(item); focus_window(item)
            },
        }
        const release = () => {
            abort.abort()
            const actions = [...windows].filter(item => state.windows.includes(item)).map(item => () => close_window(item))
            for (const done of [...actions, ...cleanup.splice(0)]) {
                try { done() } catch (error) { console.warn(`Plugin ${id} cleanup failed`, error) }
            }
        }
        mounted.set(id, { module, api, release, private: hidden })
        try { const done = module.mount?.(api); if (typeof done === "function") cleanup.unshift(done) }
        catch (error) { release(); mounted.delete(id); console.warn(`Plugin ${id} failed to start`, error) }
    }

    function components(): void {
        for (const element of document.querySelectorAll<HTMLElement>("[data-component]")) {
            if (seen.has(element)) continue
            const entry = mounted.get(element.dataset.plugin || ""), start = entry?.module.components?.[element.dataset.component!]
            if (!start) continue
            seen.add(element)
            try { start(element, entry!.api) } catch (error) { console.warn(`Component ${element.dataset.component} failed`, error) }
        }
    }

    async function load_public(): Promise<void> {
        for (const plugin of await plugin_registry()) {
            if (!plugin.client) continue
            try { mount(plugin.id, await load_script(plugin.client, plugin.client_sha256) as Extension, false) }
            catch (error) { console.warn(`Plugin ${plugin.id} failed to load`, error) }
        }
        components()
    }

    // Private runtimes come from the owner's editor node after sign-in and are dropped on sign-out.
    async function load_private(): Promise<void> {
        const mine = ++generation, auth = await get_auth()
        if (mine !== generation || life.signal.aborted) return
        if (auth.user?.role !== "owner" || auth.user.step_up) {
            for (const [id, entry] of mounted) if (entry.private) { entry.release(); mounted.delete(id) }
            return
        }
        const listed = await command({ action: "plugins", path: "/", lang: "en" })
        for (const plugin of listed.plugins || []) {
            if (!plugin.client || mounted.has(plugin.id)) continue
            try {
                const { code } = await command({ action: "plugin_client", path: "/", lang: "en", plugin: plugin.id })
                if (mine !== generation || life.signal.aborted) return
                mount(plugin.id, new Function(`${code}\nreturn jazu_plugin`)() as Extension, true)
            } catch (error) { console.warn(`Plugin ${plugin.id} failed to load`, error) }
        }
        components()
    }

    const private_refresh = () => { void load_private().catch(error => console.warn("Private plugins failed to refresh", error)) }
    document.addEventListener("jazu:auth", private_refresh, { signal: life.signal })
    document.addEventListener("jazu:signed-out", private_refresh, { signal: life.signal })
    document.addEventListener("jazu:page", components, { signal: life.signal })
    void load_public().catch(error => console.warn("Public plugins failed to load", error))
    private_refresh()
    return () => { life.abort(); generation++; for (const entry of mounted.values()) entry.release(); mounted.clear() }
}
