/** Source selection must stay deterministic without loading a browser runtime. */
import test from "node:test"
import assert from "node:assert/strict"
import { language_of, entrypoint } from "../../../desk/window/development/project.ts"

test("project entrypoints prefer the root and preserve src paths", () => {
    assert.equal(entrypoint(["src/main.py", "main.c", "main.py", "index.html"]), "index.html")
    assert.equal(entrypoint(["src/helper.py", "src/main.py"]), "src/main.py")
    assert.throws(() => entrypoint(["readme.txt", "helper.py"]), /No supported entrypoint/)
})

test("language classification keeps automation in its agent-owned runtime", () => {
    for (const [name, language] of [["main.py", "python"], ["main.c", "c"], ["INDEX.HTML", "html"], ["main.rs", "rust"]]) assert.equal(language_of(name), language)
    assert.equal(language_of("run.auto.js"), undefined)
    assert.equal(language_of("script", "application/auto-javascript"), undefined)
    assert.equal(language_of("script", "text/x-python"), "python")
})
