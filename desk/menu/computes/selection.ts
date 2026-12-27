/* Process routing reads the selected compute without importing the menu/controller singleton. */
import type { proc_api } from "../../kernel/types.ts"

export function current_compute(p: proc_api): string {
    if (p.env.JAZU_COMPUTE) return p.env.JAZU_COMPUTE
    if (typeof window !== "undefined") {
        const snap = (window as unknown as { jazu_computes_snapshot?: { selected?: string } }).jazu_computes_snapshot
        if (snap?.selected) return snap.selected
    }
    try {
        if (typeof sessionStorage !== "undefined") return sessionStorage.getItem("jazu:compute") || "vfs"
    } catch { /* Denied browser storage retains the shared-computer default. */ }
    return "vfs"
}
