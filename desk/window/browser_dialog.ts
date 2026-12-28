/* Chromium dialogs use the same accessible modal presentation as host login. Website text is never HTML. */
import { state, text } from "../index.ts"
import { dialog_close_button } from "../site/dialog.ts"
import type { Browser_Dialog } from "../../shared/host/views.ts"

export function browser_dialog(value: Browser_Dialog, signal: AbortSignal = new AbortController().signal): Promise<{ accept: boolean, value?: string }> {
    if (signal.aborted) return Promise.resolve({ accept: false })
    return new Promise(resolve => {
        const dialog = document.createElement("dialog"), form = document.createElement("form"), header = document.createElement("div"), title = document.createElement("h2"), origin = document.createElement("p"), message = document.createElement("p"), actions = document.createElement("div"), input = document.createElement("input")
        let ended = false
        dialog.className = "desk_save_dialog"; dialog.dataset.browserDialog = ""; dialog.setAttribute("aria-label", text("browser_dialog_title"))
        header.className = "desk_dialog_header"; actions.className = "desk_dialog_actions"
        title.textContent = text("browser_dialog_title"); origin.textContent = value.origin; message.textContent = value.message
        const done = (accept: boolean) => { if (ended) return; ended = true; signal.removeEventListener("abort", cancel); dialog.close(); dialog.remove(); resolve({ accept, ...(value.kind === "prompt" ? { value: input.value } : {}) }) }
        const cancel = () => done(false)
        header.append(title, dialog_close_button(text("dialog_close"), cancel, state.data?.icons?.close || "")); form.append(header, origin, message)
        if (value.kind === "prompt") { input.value = value.initial ?? ""; input.maxLength = 16384; input.setAttribute("aria-label", text("browser_dialog_title")); form.append(input) }
        if (value.kind !== "alert") { const button = document.createElement("button"); button.type = "button"; button.textContent = text("files_cancel"); button.addEventListener("click", cancel); actions.append(button) }
        const accept = document.createElement("button"); accept.type = "submit"; accept.textContent = text("files_ok"); actions.append(accept); form.append(actions); dialog.append(form)
        form.addEventListener("submit", event => { event.preventDefault(); done(true) }); dialog.addEventListener("cancel", event => { event.preventDefault(); cancel() }); signal.addEventListener("abort", cancel, { once: true })
        document.body.append(dialog); dialog.showModal(); (value.kind === "prompt" ? input : accept).focus()
    })
}
