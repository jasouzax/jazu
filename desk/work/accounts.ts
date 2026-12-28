/* First-party account dialogs share the site's session and passkey controls. */
import { get_auth, refresh_identity } from "./sign.ts"
import { dialog_close_button } from "../site/dialog.ts"
export function account_text(key: string): string {
    const labels = document.querySelector<HTMLElement>("[data-jazu-labels]")?.dataset.jazuLabels
    try {
        return (labels ? JSON.parse(labels)[key] : undefined) ?? key
    } catch {
        return key
    }
}
export async function account_request(path: string, body: unknown): Promise<any> {
    const auth = await get_auth(),
        response = await fetch(path, {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "content-type": "application/json",
                "x-jazu-work": "1",
                ...(auth.csrf ? { "x-jazu-csrf": auth.csrf } : {})
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(30000)
        })
    const data = await response.json()
    if (!response.ok)
        throw Object.assign(Error(data.error?.message ?? account_text("jazu_failed")), { code: data.error?.code })
    return data
}
export function account_dialog(title: string): {
    dialog: HTMLDialogElement
    form: HTMLFormElement
    status: HTMLParagraphElement
} {
    const dialog = document.createElement("dialog"),
        form = document.createElement("form"),
        header = document.createElement("div"),
        heading = document.createElement("h2"),
        status = document.createElement("p")
    dialog.className = "desk_save_dialog jazu_account_dialog"
    dialog.dataset.jazuDialog = ""
    heading.id = "jazu-dialog-title"
    heading.textContent = title
    dialog.setAttribute("aria-labelledby", heading.id)
    header.className = "desk_dialog_header"
    header.append(
        heading,
        dialog_close_button(account_text("host_close"), () => dialog.close(), account_text("host_close_icon"))
    )
    status.setAttribute("role", "status")
    form.append(header, status)
    dialog.append(form)
    document.body.append(dialog)
    dialog.addEventListener("close", () => dialog.remove(), { once: true })
    return { dialog, form, status }
}
export function account_field(form: HTMLElement, label: string, type = "text"): HTMLInputElement {
    const wrap = document.createElement("label"),
        field = document.createElement("input")
    wrap.textContent = label
    field.type = type
    field.required = true
    field.maxLength = type === "password" ? 1024 : 254
    wrap.append(field)
    form.append(wrap)
    return field
}
export function open_account(mode: "login" | "enroll" | "password" = "login", token?: string): void {
    document.querySelector<HTMLDialogElement>("[data-jazu-dialog]")?.close()
    const { dialog, form, status } = account_dialog(
        account_text(mode === "password" ? "jazu_password" : mode === "enroll" ? "jazu_enroll" : "jazu_login")
    )
    const address = mode === "login" ? account_field(form, account_text("jazu_address"), "email") : null
    if (address) address.autocomplete = "username"
    const previous = mode === "password" ? account_field(form, account_text("jazu_previous"), "password") : null
    if (previous) previous.autocomplete = "current-password"
    const password = account_field(
        form,
        account_text(mode === "login" ? "host_password" : "jazu_new_password"),
        "password"
    )
    password.autocomplete = mode === "login" ? "current-password" : "new-password"
    if (mode !== "login") password.minLength = 15
    const repeat = mode !== "login" ? account_field(form, account_text("jazu_repeat"), "password") : null
    if (repeat) repeat.autocomplete = "new-password"
    const submit = document.createElement("button")
    submit.type = "submit"
    submit.textContent = account_text(mode === "login" ? "host_submit" : "jazu_save")
    form.append(submit)
    form.addEventListener("submit", (event) => {
        event.preventDefault()
        if (submit.disabled) return
        if (repeat && repeat.value !== password.value) {
            status.textContent = account_text("jazu_password_mismatch")
            return
        }
        submit.disabled = true
        status.textContent = ""
        const body = { address: address?.value, password: password.value, previous: previous?.value, token }
        password.value = ""
        if (previous) previous.value = ""
        if (repeat) repeat.value = ""
        void account_request(`/api/_/auth/accounts/${mode}`, body)
            .then(async () => {
                dialog.close()
                try {
                    const channel = new BroadcastChannel("jazu:identity")
                    channel.postMessage("refresh")
                    channel.close()
                } catch {}
                await refresh_identity()
            })
            .catch((error) => {
                status.textContent = error.message
                password.focus()
            })
            .finally(() => {
                submit.disabled = false
            })
    })
    dialog.showModal()
    ;(address ?? previous ?? password).focus()
}
export async function account_invitation(): Promise<void> {
    const match = /^#jazu-invite=([A-Za-z0-9_-]{43})$/.exec(location.hash)
    if (!match) return
    // Initial identity painting closes dialogs from a previous account.
    await get_auth().catch(() => null)
    if (location.hash !== match[0]) return
    history.replaceState(history.state, "", location.pathname + location.search)
    open_account("enroll", match[1])
}
