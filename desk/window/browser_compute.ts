/* Browser focus and Computes selection share one owner. A browser keeps its original compute across navigation. */
import { state, focus_window, toggle_maximize, type desk_window } from "../index.ts"
import { selected_compute, select_compute, has_compute } from "../menu/computes.ts"
import { compute_of } from "../host/agent.ts"

const owners = new Map<desk_window, { compute: string, token: object }>()
let listening = false
let followed: desk_window | null = null
export function bind_browser_compute(item: desk_window, signal: AbortSignal): string {
    if (!listening) {
        listening = true
        document.addEventListener("jazu:desk:change", () => {
            if (followed === state.focused) return
            followed = state.focused
            const owner = followed && owners.get(followed)
            if (owner && owner.compute !== selected_compute() && has_compute(owner.compute)) void select_compute(owner.compute).catch(console.error)
        })
        document.addEventListener("jazu:compute-selected", () => {
            const previous = state.focused && owners.get(state.focused)
            if (previous?.compute === selected_compute()) return
            const next = [...owners].reverse().find(([window, owner]) => owner.compute === selected_compute() && state.windows.includes(window) && !window.hidden)?.[0]
            if (next && state.maximized && state.maximized !== next) toggle_maximize(next)
            else if (next || previous) focus_window(next ?? null)
        })
    }
    const token = {}, compute = compute_of(item, selected_compute)
    owners.set(item, { compute, token })
    if (state.focused === item) followed = item
    if (state.focused === item && compute !== selected_compute() && has_compute(compute)) void select_compute(compute).catch(console.error)
    signal.addEventListener("abort", () => { if (owners.get(item)?.token === token) owners.delete(item) }, { once: true })
    return compute
}
