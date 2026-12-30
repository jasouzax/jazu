/** Source selection must stay deterministic without loading a browser runtime. */
import test from "node:test"
import assert from "node:assert/strict"
import { language_of, entrypoint, find_entrypoint } from "../../../desk/window/development/project.ts"
import { reference_body, program_references } from "../../../desk/window/development/reference.ts"
import { parseHTML } from "linkedom"

test("project entrypoints prefer the root and preserve src paths", () => {
    assert.equal(entrypoint(["src/main.py", "main.c", "main.py", "index.html"]), "index.html")
    assert.equal(entrypoint(["src/helper.py", "src/main.py"]), "src/main.py")
    assert.equal(entrypoint(["project/src/helper.py", "project/src/main.py"]), "project/src/main.py")
    assert.equal(find_entrypoint(["first/main.py", "second/main.py"]), undefined)
    assert.throws(() => entrypoint(["readme.txt", "helper.py"]), /No supported entrypoint/)
})

test("language classification keeps automation in its agent-owned runtime", () => {
    for (const [name, language] of [["main.py", "python"], ["main.c", "c"], ["INDEX.HTML", "html"], ["main.rs", "rust"]]) assert.equal(language_of(name), language)
    assert.equal(language_of("run.auto.js"), undefined)
    assert.equal(language_of("script", "application/auto-javascript"), undefined)
    assert.equal(language_of("script", "text/x-python"), "python")
})

test("program references include searchable language and automation examples without loading remote manuals", () => {
    const original = globalThis.document
    globalThis.document = parseHTML("<html><body></body></html>").document as unknown as Document
    try {
        const root = reference_body("javascript", key => key === "program_help_web" ? "Web オブジェクト" : key)
        assert(root.textContent?.includes("new API")); assert(root.textContent?.includes("new Web"))
        const input = root.querySelector("input")!
        input.value = "process.stdin"; input.dispatchEvent(new document.defaultView!.Event("input"))
        assert.equal(root.querySelectorAll("details:not([hidden])").length, 1)
        input.value = "Web オブジェクト"; input.dispatchEvent(new document.defaultView!.Event("input"))
        assert.equal(root.querySelectorAll("details:not([hidden])").length, 1)
        for (const reference of Object.values(program_references)) for (const [, url] of reference.manuals) assert.equal(new URL(url).protocol, "https:")
        for (const link of root.querySelectorAll("a")) { assert.equal(link.target, "_blank"); assert.match(link.rel, /noopener/) }
        const unavailable = reference_body("unknown", key => key === "program_reference_unsupported" ? "Unavailable runtime" : key)
        assert(unavailable.textContent?.includes("Unavailable runtime")); assert.equal(unavailable.querySelector("input"), null)
    } finally { globalThis.document = original }
})
