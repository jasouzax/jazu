/** Route-independent desktop menu eligibility. */
export const menu_order = ["sites", "overview", "rooms", "people", "computes", "files", "versions", "sessions", "windows", "options"] as const
export type Menu_Context = { site: string, compute: string, repository: boolean, sessions: boolean, authorized: boolean, windows: number, options: boolean }
export function menu_visible(kind: string, context: Menu_Context): boolean {
    switch (kind) {
        case "overview": return /^\/(?:projects|notes)\//.test(context.site)
        case "people": return context.authorized
        case "files": return context.compute !== "router"
        case "versions": return context.compute !== "router" && context.repository
        case "sessions": return context.compute === "server" && context.sessions
        case "windows": return context.windows > 0
        case "options": return context.windows > 0 && context.options
        default: return true
    }
}
