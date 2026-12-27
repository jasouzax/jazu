/** Owner project settings, title visibility and deletion controls. Injected transport and strings work in any host. */
import { project_visibilities, type Project_Settings, type Project_Settings_State } from "../../shared/content/project_settings.ts"
import type { Editor_Command } from "../../shared/content/editor.ts"

export type Project_Settings_Options = {
    id: string, lang: string,
    command(input: Editor_Command): Promise<unknown>,
    text(key: string): string,
    dirty(value: boolean): void,
    saved(visibility: Project_Settings["visibility"]): void,
    removed(): void,
}
/** Title control uses the same optimistic settings transaction as the full form. */
export async function project_visibility_control(options: Pick<Project_Settings_Options, "id" | "lang" | "command" | "text"> & { ready(): boolean, saved(): Promise<void> }): Promise<HTMLElement> {
    const request = { target: "project" as const, project: options.id, path: `/projects/${options.id}`, lang: options.lang }
    let state = await options.command({ ...request, action: "settings" }) as Project_Settings_State
    const group = document.createElement("span"), toggle = document.createElement("button"), status = document.createElement("span")
    group.className = "desk_overview_visibility"; toggle.type = "button"; status.setAttribute("role", "status")
    const paint = () => { toggle.textContent = options.text(`site_project_${state.visibility}`); toggle.ariaLabel = `${options.text("site_project_visibility")}: ${toggle.textContent}`; toggle.setAttribute("aria-pressed", String(state.visibility === "private")) }
    paint(); group.append(toggle, status)
    toggle.addEventListener("click", () => {
        if (toggle.disabled) return
        if (!options.ready()) { status.textContent = options.text("site_project_save_outline"); return }
        const visibility = state.visibility === "private" ? "public" as const : "private" as const
        toggle.disabled = true; status.textContent = options.text("site_saving")
        void (async () => {
            // Refresh immediately before the mutation; never overwrite another settings form's edits.
            const latest = await options.command({ ...request, action: "settings" }) as Project_Settings_State
            const settings = { ...latest, visibility }
            await options.command({ ...request, action: "edit", revision: latest.revision, settings })
            state = { ...latest, visibility: settings.visibility }; paint(); status.textContent = options.text("site_saved")
            await options.saved()
        })().catch(error => { status.textContent = error instanceof Error ? error.message : String(error) }).finally(() => { toggle.disabled = false })
    })
    return group
}
export async function project_settings_form(options: Project_Settings_Options): Promise<HTMLFormElement> {
    const { text } = options, request = { target: "project" as const, project: options.id, path: `/projects/${options.id}`, lang: options.lang }
    const state = await options.command({ ...request, action: "settings" }) as Project_Settings_State
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, value = "") => { const node = document.createElement(tag); node.textContent = value; return node }
    const form = el("form"), heading = el("h2", text("site_project_settings")), status = el("p"), actions = el("div")
    form.className = "desk_site_editor"; form.dataset.projectSettings = ""; heading.tabIndex = -1
    status.className = "desk_site_editor_status"; status.setAttribute("role", "status"); actions.className = "desk_site_editor_actions"
    const labelled = <T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(key: string, control: T, value: string): T => {
        const label = el("label", text(key)); control.value = value; label.append(control); form.append(label); return control
    }
    form.append(heading)
    const name = labelled("site_project_name", el("input"), state.name)
    const description = labelled("site_project_description", el("textarea"), state.description)
    const date = labelled("site_project_date", el("input"), state.date)
    const select = el("select")
    for (const level of project_visibilities) { const option = el("option", text(`site_project_${level}`)); option.value = level; select.append(option) }
    const visibility = labelled("site_project_visibility", select, state.visibility)
    const collaborators = labelled("site_project_collaborators", el("textarea"), state.collaborators.join("\n"))
    form.append(el("p", text("site_project_collaborators_hint")))
    const authors = labelled("site_project_authors", el("textarea"), state.authors.join("\n"))
    form.append(el("p", text("site_project_authors_hint")), el("p", text("site_project_languages")))
    name.required = date.required = true; name.maxLength = 512; date.maxLength = 64
    const save = el("button", text("site_save")), cancel = el("button", text("site_cancel")), remove = el("button", text("site_project_delete"))
    save.type = "submit"; cancel.type = remove.type = "button"
    actions.append(save, cancel, remove, status); form.append(actions)
    let changed = false
    const mark = (value: boolean) => { changed = value; options.dirty(value) }
    form.addEventListener("input", () => mark(true))
    const run = async (task: () => Promise<void>) => {
        form.inert = true; status.textContent = text("site_saving")
        try { await task() }
        catch (error) { status.textContent = error instanceof Error ? error.message : String(error) }
        finally { form.inert = false }
    }
    cancel.addEventListener("click", () => { if (!changed || window.confirm(text("site_discard"))) { mark(false); form.remove() } })
    remove.addEventListener("click", () => {
        if (!window.confirm(text("site_project_remove_confirm"))) return
        void run(async () => { await options.command({ ...request, action: "delete", revision: state.revision }); mark(false); form.remove(); options.removed() })
    })
    form.addEventListener("submit", event => {
        event.preventDefault()
        const settings: Project_Settings = {
            name: name.value, description: description.value, date: date.value, visibility: visibility.value as Project_Settings["visibility"],
            collaborators: collaborators.value.split(/[\s,]+/).filter(Boolean), authors: authors.value.split(/[\n,]+/).map(item => item.trim()).filter(Boolean),
        }
        void run(async () => { await options.command({ ...request, action: "edit", revision: state.revision, settings }); mark(false); form.remove(); options.saved(settings.visibility) })
    })
    return form
}

/** The owner's way back into private projects, which have no page on the built site. */
export async function private_project_list(options: { lang: string, command(input: Editor_Command): Promise<unknown>, text(key: string): string, choose(id: string): void }): Promise<HTMLElement> {
    const { projects } = await options.command({ target: "project", action: "list", path: "/projects", lang: options.lang }) as { projects: { id: string, name: string }[] }
    const box = document.createElement("div"), heading = document.createElement("h2")
    box.className = "desk_site_editor"; box.dataset.privateProjects = ""; heading.textContent = options.text("site_project_private_list"); heading.tabIndex = -1; box.append(heading)
    if (!projects.length) { const empty = document.createElement("p"); empty.textContent = options.text("site_project_private_none"); box.append(empty) }
    for (const project of projects) {
        const button = document.createElement("button"), link = document.createElement("a"), row = document.createElement("p")
        button.type = "button"; button.textContent = `${project.name} (${project.id})`; button.addEventListener("click", () => options.choose(project.id))
        link.href = `/projects/${project.id}`; link.target = "_blank"; link.rel = "noopener"; link.textContent = options.text("site_project_open")
        row.append(button, " ", link); box.append(row)
    }
    return box
}
