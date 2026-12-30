/** Opaque HTML execution frame. Only its parent can initialize/evaluate; no parent DOM or storage access. */
let token = "", evaluate: ((code: string, event?: Event) => unknown) | undefined
const send = (type: string, value?: unknown) => parent.postMessage({ type, token, value }, "*")
const describe = (value: unknown): string => {
    if (value instanceof Error) return value.stack || value.message
    if (typeof value === "string") return value
    try { return JSON.stringify(value) ?? String(value) } catch { return String(value) }
}
window.addEventListener("error", event => {
    if (event.error || event.message) send("program:error", event.error ? describe(event.error) : event.message)
    else if (event.target instanceof Element) send("program:error", `Resource failed to load: ${event.target.getAttribute("src") || event.target.getAttribute("href") || event.target.tagName}`)
}, true)
window.addEventListener("unhandledrejection", event => send("program:error", describe(event.reason)))
window.addEventListener("message", async event => {
    if (event.source !== parent) return
    const data = event.data
    if (data?.type === "program:init" && !token && typeof data.token === "string") {
        token = data.token
        try {
            const parsed = new DOMParser().parseFromString(data.html, "text/html")
            // Object URLs belong to this opaque origin, rather than the privileged parent's origin.
            const urls = new Map<string, string>((data.files as { name: string, file: Blob }[]).map(file => [file.name, URL.createObjectURL(file.file)]))
            const asset = (value: string, from: string): string => {
                if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return value
                const url = new URL(value, `https://project.invalid/${from}`)
                return (urls.get(url.pathname.slice(1)) || value) + url.hash
            }
            for (const element of parsed.querySelectorAll<HTMLElement>("[src],link[href]")) {
                const key = element.hasAttribute("src") ? "src" : "href"
                element.setAttribute(key, asset(element.getAttribute(key)!, data.entry))
            }
            document.head.replaceChildren(...Array.from(parsed.head.childNodes)); document.body.replaceChildren(...Array.from(parsed.body.childNodes))
            for (const level of ["log", "info", "debug", "warn", "error"] as const) console[level] = (...args) => send(`program:${level}`, args.map(describe).join(" "))
            for (const style of data.styles as { path: string, text: string }[]) {
                if (/@import\b/i.test(style.text)) throw new Error("CSS imports are not supported by this runtime; add stylesheets to the HTML entrypoint")
                const sheet = new CSSStyleSheet()
                // CSSOM styles keep the parent CSP strict; project styles apply only inside this sandbox.
                await sheet.replace(style.text.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (_match, _quote, value) => `url("${asset(value.trim(), style.path).replaceAll('"', '%22')}")`))
                document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
            }
            for (const element of document.querySelectorAll<HTMLElement>("[style]")) { const style = element.getAttribute("style")!; element.removeAttribute("style"); element.style.cssText = style }
            const bridge = { set_evaluator(callback: (source: string, event?: Event) => unknown) { evaluate = callback } }
            const code = data.scripts.join("\n;\n")
            // An explicit Start runs user source inside this opaque frame, under the inherited CSP's eval policy.
            const run = new Function("bridge", `bridge.set_evaluator((source, event) => eval(source));\n${code}`)
            send("program:running")
            try { run(bridge) } catch (error) { send("program:error", describe(error)) }
            for (const element of document.querySelectorAll("*")) for (const attribute of Array.from(element.attributes)) {
                if (!/^on[a-z]+$/i.test(attribute.name)) continue
                element.removeAttribute(attribute.name)
                element.addEventListener(attribute.name.slice(2), event => { try { evaluate?.(attribute.value, event) } catch (error) { send("program:error", describe(error)) } })
            }
            document.dispatchEvent(new Event("DOMContentLoaded")); window.dispatchEvent(new Event("load"))
        } catch (error) { send("program:error", describe(error)); send("program:failed") }
    } else if (data?.type === "program:eval" && data.token === token && evaluate) {
        Promise.resolve().then(() => evaluate!(data.code)).then(value => send("program:log", describe(value)), error => send("program:error", describe(error)))
    }
})
parent.postMessage({ type: "program:frame-ready" }, "*")
