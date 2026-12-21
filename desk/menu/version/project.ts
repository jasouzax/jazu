/** Project Versions forms operate on a captured repository and expected HEAD, showing native Git errors without resetting work. */
import { text } from "../../index.ts"
import { selected_directory } from "../../fs/opfs.ts"
import { active_compute } from "../computes.ts"
import { selected_project } from "../projects.ts"
import type { Project_Workspace, Project_Git_Command } from "../../../shared/content/editor.ts"

const t = (key: string) => text(`site_project_${key}`)
export function project_version_tools(panel: HTMLElement, refresh: () => Promise<void>, signal: AbortSignal): { update(workspace?: Project_Workspace): void, busy(): boolean } {
    const section = document.createElement("section"), heading = document.createElement("h3"), changes = document.createElement("pre"), status = document.createElement("p")
    const commit_form = document.createElement("form"), message_label = document.createElement("label"), message = document.createElement("input"), commit = document.createElement("button")
    const branch_form = document.createElement("form"), action_label = document.createElement("label"), action = document.createElement("select"), value_label = document.createElement("label"), value = document.createElement("input"), apply = document.createElement("button")
    section.className = "desk_project_versions"; section.hidden = true
    heading.textContent = t("changes"); changes.className = "desk_project_changes"
    status.setAttribute("role", "status")
    message_label.textContent = t("message"); message.required = true; message.maxLength = 4096; message_label.append(message)
    commit.textContent = t("commit"); commit.type = "submit"; commit_form.append(message_label, commit)
    action_label.textContent = t("operation")
    for (const key of ["branch", "checkout", "merge", "tag", "delete_branch"]) action.append(new Option(t(key), key))
    action_label.append(action); value_label.textContent = t("ref_name"); value.required = true; value.maxLength = 255; value_label.append(value)
    const refs = document.createElement("datalist"); refs.id = "cms-project-refs"; value.setAttribute("list", refs.id)
    apply.textContent = t("apply"); apply.type = "submit"; branch_form.append(action_label, value_label, refs, apply)
    section.append(heading, changes, commit_form, branch_form, status); panel.prepend(section)
    let snapshot: Project_Workspace | undefined, busy = false
    async function change(form: HTMLFormElement, git: Project_Git_Command): Promise<void> {
        const directory = selected_directory() || "/", compute = active_compute().id, project = selected_project(directory, compute), current = snapshot
        if (busy || !current || !project || project.workspace.project !== current.project) return
        if (git.action === "delete_branch" && !window.confirm(t("delete_confirm").replace("{name}", git.value))) return
        busy = true; commit_form.inert = branch_form.inert = true; status.textContent = text("site_saving")
        try {
            await project.command({ action: "edit", target: "project", project: current.project, path: current.path.replace(/^\/srv/, ""), lang: document.documentElement.lang, revision: current.revision, git })
            if (!signal.aborted && selected_directory() === directory && active_compute().id === compute) { form.reset(); status.textContent = text("site_saved") }
        } catch (error) { if (!signal.aborted) status.textContent = error instanceof Error ? error.message : String(error) }
        finally {
            busy = false; commit_form.inert = branch_form.inert = false
            if (!signal.aborted) { document.dispatchEvent(new CustomEvent("jazu:fs:changed", { detail: { path: directory } })); await refresh() }
        }
    }
    commit_form.addEventListener("submit", event => { event.preventDefault(); void change(commit_form, { action: "commit", value: message.value }) }, { signal })
    branch_form.addEventListener("submit", event => { event.preventDefault(); void change(branch_form, { action: action.value as Project_Git_Command["action"], value: value.value }) }, { signal })
    return {
        busy: () => busy,
        update(workspace) {
            snapshot = workspace; section.hidden = !workspace
            if (!workspace) return
            heading.textContent = `${t("changes")} · ${workspace.branch}`
            changes.textContent = workspace.changes || t("clean")
            commit.disabled = !workspace.changes
            refs.replaceChildren(...[...workspace.branches, ...workspace.tags].map(name => new Option(name, name)))
        },
    }
}
