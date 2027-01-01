import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { load_config } from "../../../shared/config.ts"
import { new_diagnostics } from "../../../shared/diag.ts"
import { load_site } from "../../../engine/load/model.ts"
import { dependency_graph, page_hash } from "../../../engine/build/graph.ts"
import { public_paper_sources } from "../../../engine/tags/print/research.tsx"

test("the report distinguishes localized inputs, default theme documents and alternate theme assets", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-incremental-graph-"))
    try {
        mkdirSync(join(root, "content"))
        writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} }, default_language: "en", default_theme: "basic", themes: ["basic", "alternate"] }))
        writeFileSync(join(root, "content/pages.xml"), '<page path="/" name="Home" info="English fallback"/><page path="/" name="ホーム" lang="ja" info="Japanese fallback"/><page path="/notes" name="Notes" lang="ja"/><theme name="basic"/><theme name="alternate"/>')
        const model = load_site(root, await load_config(root), new_diagnostics(), new Date("2026-12-03"))
        const graph = dependency_graph(model), edge = (from: string, to: string) => graph.edges.some(([source, target]) => source === from && target === to)
        assert(edge("language:en", "page:ja:/notes"), "default language provides missing translations")
        assert(edge("language:ja", "page:ja:/notes"))
        assert(!edge("language:ja", "page:en:/"))
        assert(edge("theme:basic", "page:ja:/notes"))
        assert(!edge("theme:alternate", "page:ja:/notes"))
        assert(edge("theme:alternate", "asset:assets/themes/manifest.json"))
        assert(edge("page:ja:/", "page:ja:/notes"), "home text supplies missing SEO descriptions")
        assert(graph.edges.every(edge => edge.every(node => graph.nodes.includes(node))))
        model.pages.reverse(); model.themes.reverse()
        assert.deepEqual(dependency_graph(model), graph, "model traversal order does not create a spurious graph change")
    } finally { rmSync(root, { recursive: true, force: true }) }
})

test("Sites invalidates other pages for navigation edits while body-only edits remain local", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-sites-graph-"))
    try {
        mkdirSync(join(root, "content")); writeFileSync(join(root, "config.json"), "{}")
        writeFileSync(join(root, "content/pages.xml"), '<page path="/" name="Home"/><page path="/child" name="Child" info="Before"><hero name="Child"/></page>')
        const model = load_site(root, await load_config(root), new_diagnostics(), new Date("2026-12-14")), home = model.pages.find(page => page.path === "/")!, child = model.pages.find(page => page.path === "/child")!
        const hash = () => page_hash(model, home, "renderer", "")
        const first = hash(); child.node.children[0].attrs.info = "Body-only change"
        assert.equal(hash(), first)
        child.info = "Navigation description changed"
        assert.notEqual(hash(), first)
        const changed = hash(); child.name = "Renamed page"
        assert.notEqual(hash(), changed)
    } finally { rmSync(root, { recursive: true, force: true }) }
})

test("research catalogs track other notes and exclude private and foreign-language papers", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-citation-graph-"))
    try {
        mkdirSync(join(root, "content")); writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} } }))
        writeFileSync(join(root, "content/pages.xml"), '<page path="/" name="Home"/><note id="first" name="First"><research kind="note"><p>First body</p></research></note><note id="second" name="Second"><research kind="note"><p>Source<ref id="source">Citation before</ref></p></research></note><note id="private" name="Private" private="true"><research kind="note"><p>Private text</p></research></note><note id="foreign" name="Foreign" lang="ja"><research kind="note"><p>Japanese</p></research></note>')
        const model = load_site(root, await load_config(root), new_diagnostics(), new Date("2027-01-01"))
        const first = model.pages.find(page => page.path === "/notes/first")!
        const hash = () => page_hash(model, first, "renderer", "")
        const before = hash()
        assert(!public_paper_sources(model, "en").some(source => source.id === "notes/private"))
        model.objects.find(node => node.attrs.id === "foreign")!.children[0].children[0].text = "Changed foreign text"
        assert.equal(hash(), before)
        model.objects.find(node => node.attrs.id === "second")!.children[0].children[0].children[0].text = "Citation after"
        assert.notEqual(hash(), before)
        assert(dependency_graph(model).edges.some(([source, target]) => source.endsWith("content/pages.xml") && target === "page:en:/notes/first"))
    } finally { rmSync(root, { recursive: true, force: true }) }
})
