/** Explicit contact attribution is rendered safely; membership credentials stay out of generated pages. */
import { parseHTML } from "linkedom"
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { public_authors, valid_project_author, public_author } from "../../../shared/content/project_authors.ts"
import { load_model } from "../../../src/server/editor/validate.ts"
import { render_research_view } from "../../../engine/tags/print/research.tsx"
import { to_html } from "../../../shared/vnode/vnode.tsx"

test("explicit names and contacts are distinct from collaborator credentials and sign-in identity", () => {
    assert.deepEqual(public_authors({ collaborators: "private@gmail.com,eva@jasouza.com,john@ppl.jasouza.com,x@evil-jasouza.com" }, "jasouza.com"), ["eva@jasouza.com", "john@ppl.jasouza.com"])
    assert.deepEqual(public_authors({ authors: "Jane Doe, contact@gmail.com, Jane <j@gmail.com>", collaborators: "eva@jasouza.com" }, "jasouza.com"), ["Jane Doe", "contact@gmail.com", "Jane <j@gmail.com>"])
    assert.deepEqual(public_authors({}, "jasouza.com"), [])
    for (const value of ["", "Jane <no-email>", "Jane <j@gmail.com><script>", "bad\nname", "bad,email", "x".repeat(257)]) assert.equal(valid_project_author(value), false)
    assert.equal(public_author("contact@gmail.com", "jasouza.com"), false)
})

test("the static outline shows authors and the page model carries no addresses", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-authors-"))
    try {
        mkdirSync(join(root, "content"))
        writeFileSync(join(root, "config.json"), JSON.stringify({ base_url: "https://jasouza.com", languages: { en: {} } }))
        writeFileSync(join(root, "content", "site.xml"), '<page path="/" name="Home"><hero name="Home"/></page>\n<project id="demo" name="Demo" date="2026-01-02" collaborators="private@gmail.com" authors="Jane Doe &lt;jane@external.com&gt;, other@gmail.com"><research/></project>\n')
        const model = await load_model(root, new Map()), page = model.pages.find(item => item.path === "/projects/demo")!
        const html = to_html(render_research_view({ model, page, lang: "en" } as never) as never)
        const authors = parseHTML(html).document.querySelector(".research_paper_authors")!
        assert.deepEqual([...authors.querySelectorAll(".research_paper_author")].map(node => node.textContent), ["Jane Doejane@external.com", "other@gmail.com"])
        assert.doesNotMatch(html, /private@gmail.com/)
        const seen = new WeakSet()
        assert.doesNotMatch(JSON.stringify(model.pages, (key, value) => { if (key === "parent" || key === "file") return undefined; if (value && typeof value === "object") { if (seen.has(value)) return undefined; seen.add(value) } return value }), /@gmail\.com/)
    } finally { rmSync(root, { recursive: true, force: true }) }
})
