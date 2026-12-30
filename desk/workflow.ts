/** Page presets use ordinary desk windows and the same live split graph as manual work. */
import { state, focus_window, type desk_window } from "./index.ts"
import { set_sources } from "./plugin/flow.ts"
import { load_file, open_source, render_window } from "./window/index.ts"
import { filesystem_initialized } from "./fs/opfs.ts"
import { make_fs } from "./fs/vfs.ts"
import { computes_initialized, selected_compute } from "./menu/computes.ts"
import { compute_of } from "./host/agent.ts"
import { seed_entries } from "./window/collection/model.ts"
export function init_workflow(desk: HTMLElement, windows?: desk_window[]): void {
    const preset = desk.querySelector(".desk_site_map")
    const [parent, child, merged] = windows || [...desk.querySelectorAll<HTMLElement>(":scope > .desk_wbox")].map(element => state.windows.find(item => item.el === element)!)
    if (!parent || !child) return
    if (desk.dataset.workflow === "compare" && !child.file) {
        child.picks.own = true; child.mode = "edit"; render_window(child)
    }
    if (desk.dataset.options) focus_window(parent)
    if (desk.dataset.workflow === "pdf-merge" && merged) {
        set_sources(merged, [parent, child]); render_window(merged)
    }
    if (desk.dataset.workflow?.startsWith("image-") || desk.dataset.workflow?.startsWith("video-") || desk.dataset.workflow?.startsWith("audio-")) {
        // Static defaults remain selected until users choose a different format.
        child.mode = desk.dataset.workflow.endsWith("editor") || desk.dataset.workflow.endsWith("trimmer") ? "edit" : "view"
        render_window(child)
    }
    if (desk.dataset.workflow === "pdf-rotate" && !child.conversion) {
        // A quarter turn by default, so the page does what its name says before any setting is touched.
        child.conversion = { pdf_rotation: "90" }; render_window(child)
    }
    if (/^pdf-to-(jpeg|jpg|png|webp)$/.test(desk.dataset.workflow || "") && !child.conversion) {
        child.conversion = { pdf_pages: "" }; render_window(child)
    }
    const language = desk.dataset.environment
    if (language !== "python" && language !== "c" && language !== "html" && language !== "project") return
    const source = language === "python" || language === "project" ? 'print("Hello, world!")\n' : language === "html" ? '<!doctype html><html><body><h1>Hello, world!</h1><script>console.log("Hello, world!")</script></body></html>\n' : '#include <stdio.h>\nint main(void) { printf("Hello, world!\\n"); return 0; }\n'
    const path = `/tmp/code.${language === "python" ? "py" : language === "html" ? "html" : "c"}`
    const current = () => state.desk === desk && desk.querySelector(".desk_site_map") === preset && desk.isConnected && parent.el.isConnected && child.el.isConnected && state.windows.includes(parent) && state.windows.includes(child)
    void (async () => {
        await filesystem_initialized()
        await computes_initialized()
        if (!current()) return
        // Hydrated folder windows have an empty path, so replace their early default stamp after restoration.
        compute_of(parent, selected_compute, selected_compute())
        child.development = language; child.picks = { mime: false, mode: true, own: false }; child.mode = "view"
        if (language === "project") {
            parent.folder_view = true; parent.mode = "edit"
            seed_entries(parent, { id: crypto.randomUUID(), name: "main.py", mime: "text/x-python", file: new Blob([source], { type: "text/x-python" }) })
            render_window(parent); render_window(child); focus_window(parent); return
        }
        const fs = make_fs(() => [])
        await fs.write(path, source)
        if (!current()) return
        await open_source(parent, `file://${path}`)
        if (!current()) return
        parent.mode = "edit"; render_window(parent); focus_window(parent)
    })().catch(async error => {
        if (!current()) return
        await load_file(parent, new Blob([source], { type: "text/plain" }), path.split("/").pop()!, path)
        child.error = String(error); render_window(child)
    })
}
