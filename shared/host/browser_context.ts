/** Browser ownership travels with a script's session key, including after reconnects and restarts. */
export type Browser_Context = { computer?: string, parent_computer?: string }
const profile = /^[a-z0-9][a-z0-9_-]{0,63}$/
const prefix = "/.jazu-computes/"
export function script_key(path: string, context: Browser_Context): string {
    if (!context.computer) return path
    if (!profile.test(context.computer) || context.parent_computer && !profile.test(context.parent_computer)) throw new Error("Invalid computer profile")
    return `${prefix}${context.computer}/${context.parent_computer || "_"}/${encodeURIComponent(path)}`
}
export function script_context(key: string): Browser_Context & { path: string } {
    if (!key.startsWith(prefix)) return { path: key }
    const parts = key.slice(prefix.length).split("/")
    if (parts.length !== 3 || !profile.test(parts[0]) || parts[1] !== "_" && !profile.test(parts[1])) throw new Error("Invalid computer script key")
    const path = decodeURIComponent(parts[2])
    if (!path.startsWith("/") || !path.endsWith(".auto.js") || path.includes("\0")) throw new Error("Invalid script path")
    return { path, computer: parts[0], ...(parts[1] !== "_" ? { parent_computer: parts[1] } : {}) }
}
