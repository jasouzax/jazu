/** Versions uses the site's configured code glyph, including theme font coverage. */
import { state } from "../../index.ts"

export function version_icon(): HTMLSpanElement {
    const icon = document.createElement("span")
    icon.className = "desk_menu_tab_icon"; icon.setAttribute("aria-hidden", "true"); icon.dataset.versionIcon = ""
    icon.textContent = state.data?.icons?.code || ""
    return icon
}
