/** Searchable offline examples for supported program views; manual links open only on user activation. */
type Topic = readonly [heading: string, code: string]
type Reference = { name: string, manuals: readonly [string, string][], topics: readonly Topic[] }

const javascript: Topic[] = [
    ["syntax", 'const values = [1, 2, 3];\nconst doubled = values.map(value => value * 2);\nconsole.log(doubled);\n\nfunction sum(a, b) { return a + b; }'],
    ["async", 'async function task() { return 42; }\ntry {\n    const result = await task();\n    console.log(result);\n} catch (error) {\n    console.error(error);\n}'],
]
export const program_references: Readonly<Record<string, Reference>> = {
    python: { name: "Python", manuals: [["Python 3.12", "https://docs.python.org/3.12/reference/index.html"]], topics: [
        ["syntax", 'values = [1, 2, 3]\nfor value in values:\n    print(value * 2)\n\ndef total(items):\n    return sum(items)\n\nprint(total(values))'],
        ["io", 'name = input("Name: ")\nprint("Hello,", name)\n\nimport sys\nprint("Diagnostic", file=sys.stderr)'],
        ["files", 'from pathlib import Path\n\npath = Path("/home/user/result.txt")\npath.write_text("Saved locally\\n", encoding="utf-8")\nprint(path.read_text(encoding="utf-8"))'],
        ["errors", 'try:\n    value = int("42")\nexcept ValueError as error:\n    print(error)\nelse:\n    print(value)\nfinally:\n    print("Finished")'],
    ] },
    c: { name: "C", manuals: [["C", "https://en.cppreference.com/c"]], topics: [
        ["syntax", '#include <stdio.h>\n\nint main(void) {\n    int total = 0;\n    for (int i = 0; i < 10; ++i) total += i;\n    printf("%d\\n", total);\n    return 0;\n}'],
        ["io", '#include <stdio.h>\n\nint main(void) {\n    char name[128];\n    printf("Name: ");\n    fflush(stdout);\n    if (!fgets(name, sizeof name, stdin)) return 1;\n    printf("Hello, %s", name);\n    return 0;\n}'],
        ["errors", 'fprintf(stderr, "Diagnostic: %s\\n", "details");\n// Return zero from main for success, nonzero for failure.'],
    ] },
    html: { name: "HTML / JavaScript", manuals: [["HTML", "https://developer.mozilla.org/en-US/docs/Web/HTML"], ["JavaScript", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference"]], topics: [
        ["syntax", '<!doctype html>\n<html lang="en">\n<head><title>My page</title></head>\n<body>\n  <h1>Hello</h1>\n  <button id="increment">Add one</button>\n  <output id="count">0</output>\n</body>\n</html>'],
        ["dom", 'const output = document.querySelector("#count");\nlet count = 0;\ndocument.querySelector("#increment").addEventListener("click", () => {\n    output.textContent = String(++count);\n    console.log("Count", count);\n});'],
        ...javascript,
    ] },
    javascript: { name: "JavaScript / auto.js", manuals: [["JavaScript", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference"]], topics: [
        ...javascript,
        ["io", 'console.log("Output");\nconsole.warn("Warning");\nconsole.error("Error");\n\nprocess.stdout.write("Name: ");\nprocess.stdin.once("data", bytes => {\n    console.log("Hello,", bytes.toString().trim());\n});'],
        ["web", 'const web = new Web("https://example.com");\nawait web.load();\nconsole.log(await web.q("h1").text());\nconsole.log(await web.text());\n\nawait web.goto("https://example.com");\nawait web.history(-1);\nawait web.viewport(1024, 768);\nconst title = await web.run(() => document.title);\nconsole.log(title);\n\n// Page methods:\n// goto, load, history, run, html, text, add_script, add_style,\n// wait_download, screenshot, pdf, press, window, viewport,\n// user_agent, cookies, close.\n// Queries (web.q(selector)):\n// q, exists, count, rect, text, click, hover, type, insert_text,\n// wait, waitno, scroll, press, upload.\n// Web.pages lists this script\'s pages; Web.close_all() closes them.'],
        ["api", 'const api = new API("example", { public: false });\napi.get("hello", argument => ({ hello: argument.name }));\n\nconsole.log(await API("example").get("hello", { name: "Ada" }));\n\n// Server methods: get, post, put, patch, delete.\n// Handlers receive (argument, request, response).\n// response.status = 201;\n// response.send(value); response.html(html);\n// response.file(bytes, type); response.download(bytes, name);\n// response.redirect(url);\n// api.close() removes its routes.\n// Public APIs are reachable by others; private APIs retain access checks.'],
        ["files", 'const { readFile, writeFile } = require("node:fs/promises");\nconst path = require("node:path");\n\nconst file = path.join(__dirname, "result.txt");\nawait writeFile(file, "Saved locally\\n", "utf8");\nconsole.log(await readFile(file, "utf8"));'],
    ] },
    rust: { name: "Rust", manuals: [["Rust", "https://doc.rust-lang.org/book/"]], topics: [
        ["syntax", 'fn total(values: &[i32]) -> i32 {\n    values.iter().sum()\n}\n\nfn main() {\n    let values = vec![1, 2, 3];\n    println!("{}", total(&values));\n}'],
        ["errors", 'fn read_number(text: &str) -> Result<i32, std::num::ParseIntError> {\n    text.parse()\n}\n\nmatch read_number("42") {\n    Ok(value) => println!("{value}"),\n    Err(error) => eprintln!("{error}"),\n}'],
    ] },
    project: { name: "Codebase", manuals: [], topics: [
        ["files", 'index.html\nmain.py\nmain.c\nsrc/index.html\nsrc/main.py\nsrc/main.c'],
    ] },
}

export function reference_body(language: string, translate: (key: string) => string): HTMLElement {
    const root = document.createElement("section"), heading = document.createElement("h2"), overview = document.createElement("p")
    const reference = program_references[language]
    root.className = "desk_program_reference"
    heading.textContent = `${language === "project" ? translate("program_help_project") : reference?.name || language} — ${translate("program_reference")}`
    overview.textContent = translate(`program_reference_${reference ? language : "unsupported"}`)
    root.append(heading, overview)
    const search = document.createElement("input"), topics = document.createElement("div"), empty = document.createElement("p")
    search.type = "search"; search.placeholder = search.ariaLabel = translate("program_help_search")
    empty.textContent = translate("program_help_none"); empty.setAttribute("role", "status"); empty.hidden = true
    const entries = (reference?.topics || []).map(([key, code], index) => {
        const entry = document.createElement("details"), summary = document.createElement("summary"), sample = document.createElement("pre")
        summary.textContent = translate(`program_help_${key}`); sample.textContent = code; entry.open = index === 0
        entry.append(summary, sample); topics.append(entry)
        return { entry, content: `${summary.textContent}\n${code}`.normalize("NFKC").toLocaleLowerCase() }
    })
    search.addEventListener("input", () => {
        const query = search.value.trim().normalize("NFKC").toLocaleLowerCase()
        for (const { entry, content } of entries) { entry.hidden = !content.includes(query); if (query && !entry.hidden) entry.open = true }
        empty.hidden = entries.some(({ entry }) => !entry.hidden)
    })
    if (entries.length) root.append(search, topics, empty)
    if (reference?.manuals.length) {
        const title = document.createElement("h3"), links = document.createElement("ul")
        title.textContent = translate("program_help_manual")
        for (const [name, url] of reference.manuals) {
            const row = document.createElement("li"), link = document.createElement("a")
            link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = name; row.append(link); links.append(row)
        }
        root.append(title, links)
    }
    return root
}
