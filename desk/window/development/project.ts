/** Deterministic source classification and project entrypoint precedence; no runtime or DOM ownership. */
export function language_of(name: string, mime = ""): string | undefined {
    if (/\.auto\.js$/i.test(name) || mime === "application/auto-javascript") return undefined
    if (/\.py$/i.test(name) || mime.includes("python")) return "python"
    if (/\.c$/i.test(name) || mime === "text/x-c") return "c"
    if (/\.html?$/i.test(name) || mime === "text/html") return "html"
    if (/\.rs$/i.test(name)) return "rust"
    return undefined
}
export function entrypoint(names: string[]): string {
    for (const name of ["index.html", "main.py", "main.c", "src/index.html", "src/main.py", "src/main.c"]) if (names.includes(name)) return name
    throw new Error("No supported entrypoint: index.html, main.py, main.c, or a matching file under src/")
}
