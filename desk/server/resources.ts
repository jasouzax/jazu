/* Project handles make every operation through current resource authority; they never open a node socket. */
import { get_auth } from "../work/sign.ts"
import { account_text as t, account_dialog, account_field, account_request } from "../work/accounts.ts"
import { remote_directory } from "./fs.ts"
import { register_compute } from "../menu/computes.ts"
import type { Rights, Resource_Access } from "../../shared/resource_access.ts"
import type { Fs_Request, Fs_Result } from "../../shared/protocol/wire.ts"
type Resource = {
    key: string
    node: string
    project?: string
    rights: Rights
    manage: boolean
    actions?: string[]
    policy?: Resource_Access
    revision?: number
    base_revision?: string
}
const handles = new Map<string, { release: () => void; rights: string }>()
let generation = 0
let initialized = false
async function catalog(): Promise<Resource[]> {
    const response = await fetch("/api/_/resources", {
        credentials: "same-origin",
        cache: "no-store",
        signal: AbortSignal.timeout(10000)
    })
    if (!response.ok) throw Error(t("jazu_failed"))
    return (await response.json()).resources
}
const path = (resource: Resource) =>
    `/api/_/resources/${resource.project ? `projects/${resource.node}/${resource.project}` : `nodes/${resource.node}`}`
async function sync(): Promise<void> {
    const revision = ++generation,
        auth = await get_auth().catch(() => null)
    const resources = auth?.user ? await catalog().catch(() => []) : []
    if (revision !== generation) return
    const projects = resources.filter((resource) => resource.project)
    for (const [key, handle] of handles)
        if (!projects.some((resource) => resource.key === key && JSON.stringify(resource.rights) === handle.rights)) {
            handle.release()
            handles.delete(key)
        }
    for (const resource of projects) {
        if (handles.has(resource.key)) continue
        let active = true
        const root = remote_directory(
            {
                read_only: !resource.rights.write,
                async fs(request: Fs_Request): Promise<Fs_Result> {
                    if (!active) throw new DOMException(t("jazu_failed"), "NotAllowedError")
                    const response = await account_request(path(resource) + "/fs", request)
                    if (!active) throw new DOMException(t("jazu_failed"), "NotAllowedError")
                    return response.result
                }
            },
            "/"
        )
        const release = register_compute(
            `project-${resource.node}-${resource.project}`,
            `${resource.project} (${resource.node})`,
            root,
            "server",
            false,
            { writable: resource.rights.write }
        )
        handles.set(resource.key, {
            rights: JSON.stringify(resource.rights),
            release: () => {
                active = false
                release()
            }
        })
    }
}
export function init_resources(): void {
    if (initialized) return
    initialized = true
    for (const event of ["jazu:auth", "jazu:fs:init"]) document.addEventListener(event, () => void sync())
    document.addEventListener("jazu:signed-out", () => {
        generation++
        for (const handle of handles.values()) handle.release()
        handles.clear()
    })
    void sync()
    const timer = setInterval(() => {
        if (document.visibilityState === "visible") void sync()
    }, 30000)
    window.addEventListener("focus", () => void sync())
    window.addEventListener("pagehide", () => clearInterval(timer), { once: true })
}
export async function open_resources(): Promise<void> {
    const { dialog, form, status } = account_dialog(t("jazu_resources"))
    form.addEventListener("submit", (event) => event.preventDefault())
    dialog.showModal()
    const content = document.createElement("div")
    form.append(content)
    const refresh = async () => {
        const resources = await catalog(),
            auth = await get_auth()
        content.replaceChildren()
        if (!resources.length) {
            const empty = document.createElement("p")
            empty.textContent = t("jazu_no_resources")
            content.append(empty)
        }
        if (auth.user?.role === "owner" || resources.some((resource) => resource.manage)) {
            const invite = document.createElement("fieldset"),
                legend = document.createElement("legend")
            legend.textContent = t("jazu_invite")
            invite.append(legend)
            const address = account_field(invite, t("jazu_address"), "email")
            address.required = false
            const button = document.createElement("button")
            button.type = "button"
            button.textContent = t("jazu_invite")
            invite.append(button)
            content.append(invite)
            button.onclick = () => {
                button.disabled = true
                void account_request("/api/_/auth/accounts/invite", { address: address.value })
                    .then((data) => {
                        const link = account_field(invite, t("jazu_enrollment_link"))
                        link.readOnly = true
                        link.value = data.enrollment_url
                        link.select()
                        status.textContent = t("jazu_invite_expiry")
                    })
                    .catch((error) => (status.textContent = error.message))
                    .finally(() => (button.disabled = false))
            }
        }
        for (const resource of resources) {
            const section = document.createElement("fieldset"),
                title = document.createElement("legend"),
                rights = document.createElement("p")
            title.textContent = resource.project ? `${resource.project} (${resource.node})` : resource.node
            rights.textContent = [
                resource.rights.read ? t("jazu_read") : "",
                resource.rights.write ? t("jazu_write") : "",
                resource.rights.execute ? t("jazu_execute") : ""
            ]
                .filter(Boolean)
                .join(", ")
            section.append(title, rights)
            content.append(section)
            for (const action of resource.actions ?? []) {
                const button = document.createElement("button")
                button.type = "button"
                button.textContent = `${t("jazu_run")}: ${action}`
                section.append(button)
                button.onclick = () => {
                    button.disabled = true
                    void account_request(path(resource) + "/run", { action })
                        .then((data) => {
                            status.textContent = `${t("jazu_exit")}: ${data.result.code}\n${data.result.stdout}\n${data.result.stderr}`
                        })
                        .catch((error) => (status.textContent = error.message))
                        .finally(() => (button.disabled = false))
                }
            }
            if (resource.project && (resource.rights.read || resource.rights.write)) {
                const button = document.createElement("button")
                button.type = "button"
                button.textContent = t("jazu_git_token")
                section.append(button)
                button.onclick = () => {
                    button.disabled = true
                    void account_request(path(resource) + "/token", {})
                        .then((data) => {
                            const token = account_field(section, t("jazu_git_token"))
                            token.readOnly = true
                            token.value = `${data.username}:${data.token}`
                            token.select()
                            status.textContent = t("jazu_git_token_expiry")
                        })
                        .catch((error) => (status.textContent = error.message))
                        .finally(() => (button.disabled = false))
                }
            }
            if (!resource.manage) continue
            const owners = account_field(section, t("jazu_owners"))
            owners.required = false
            owners.maxLength = 8192
            owners.value = (resource.policy?.owners ?? []).join(", ")
            const members = document.createElement("div")
            section.append(members)
            const rows: {
                id: HTMLInputElement
                read: HTMLInputElement
                write: HTMLInputElement
                execute: HTMLInputElement
            }[] = []
            const add = (id = "", grants = "") => {
                const row = document.createElement("div"),
                    address = account_field(row, t("jazu_member"))
                row.className = "jazu_resource_member"
                address.required = false
                address.value = id
                const checks = Object.fromEntries(
                    (["read", "write", "execute"] as const).map((right, index) => {
                        const label = document.createElement("label"),
                            checkbox = document.createElement("input")
                        label.className = "jazu_grant"
                        checkbox.type = "checkbox"
                        checkbox.checked = grants.includes("rwx"[index])
                        label.append(checkbox, document.createTextNode(t(`jazu_${right}`)))
                        row.append(label)
                        return [right, checkbox]
                    })
                ) as Record<"read" | "write" | "execute", HTMLInputElement>
                rows.push({ id: address, ...checks })
                members.append(row)
            }
            for (const [id, grants] of Object.entries(resource.policy?.members ?? {})) add(id, grants)
            const add_button = document.createElement("button"),
                save = document.createElement("button")
            add_button.type = save.type = "button"
            add_button.textContent = t("jazu_add_member")
            save.textContent = t("jazu_save")
            section.append(add_button, save)
            add_button.onclick = () => add()
            save.onclick = () => {
                save.disabled = true
                void (async () => {
                    const entries = rows
                        .filter((row) => row.id.value.trim())
                        .map((row) => [
                            row.id.value.trim(),
                            `${row.read.checked ? "r" : ""}${row.write.checked ? "w" : ""}${row.execute.checked ? "x" : ""}`
                        ])
                    if (new Set(entries.map(([id]) => id)).size !== entries.length)
                        throw Error(t("jazu_duplicate_member"))
                    const auth = await get_auth(),
                        response = await fetch(path(resource) + "/access", {
                            method: "PUT",
                            credentials: "same-origin",
                            headers: {
                                "content-type": "application/json",
                                "x-jazu-work": "1",
                                "x-jazu-csrf": auth.csrf
                            },
                            body: JSON.stringify({
                                revision: resource.revision,
                                base_revision: resource.base_revision,
                                policy: {
                                    owners: owners.value
                                        .split(",")
                                        .map((id) => id.trim())
                                        .filter(Boolean),
                                    members: Object.fromEntries(entries)
                                }
                            })
                        })
                    if (!response.ok) throw Error((await response.json()).error?.message ?? t("jazu_failed"))
                    status.textContent = t("jazu_saved")
                    await sync()
                    await refresh()
                })()
                    .catch((error) => (status.textContent = error.message))
                    .finally(() => (save.disabled = false))
            }
        }
    }
    void refresh().catch((error) => (status.textContent = error.message))
}
