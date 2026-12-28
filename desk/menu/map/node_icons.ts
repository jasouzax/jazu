/** Computes node kinds reuse the configured theme vocabulary; map artwork stays in geometry. */
import { state } from "../../index.ts"

const kinds: Record<string, string> = { router: "globe", computer: "compute", filesystem: "disk" }
export function node_kind_icon(kind: string | undefined): HTMLSpanElement | null {
    const name = kind && kinds[kind]
    if (!name) return null
    const icon = document.createElement("span")
    icon.className = "desk_map_icon desk_map_kind_icon"
    icon.setAttribute("aria-hidden", "true")
    icon.textContent = state.data?.icons?.[name] || ""
    return icon
}
