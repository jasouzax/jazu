/** Deterministic source classification and project entrypoint precedence; no runtime or DOM ownership. */
export function language_of(name: string, mime = ""): string | undefined {
    if (/\.auto\.js$/i.test(name) || mime === "application/auto-javascript") return undefined
    if (/\.py$/i.test(name) || mime.includes("python")) return "python"
    if (/\.c$/i.test(name) || mime === "text/x-c") return "c"
    if (/\.html?$/i.test(name) || mime === "text/html") return "html"
    if (/\.rs$/i.test(name)) return "rust"
    return undefined
}
export function find_entrypoint(names: string[]): string | undefined {
    let prefix = "", candidates = names
    while (candidates.length) {
        for (const name of ["index.html", "main.py", "main.c", "src/index.html", "src/main.py", "src/main.c"]) if (candidates.includes(name)) return prefix + name
        const root = candidates[0].split("/")[0]
        if (!candidates.every(name => name.startsWith(root + "/"))) return undefined
        prefix += root + "/"; candidates = candidates.map(name => name.slice(root.length + 1))
    }
}
export function entrypoint(names: string[]): string {
    const selected = find_entrypoint(names)
    if (selected) return selected
    throw new Error("No supported entrypoint: index.html, main.py, main.c, or a matching file under src/")
}
