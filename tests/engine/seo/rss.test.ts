/* Feed privacy, escaping and language isolation are publication boundaries. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { rss_xml } from "../../../engine/routes/notes/rss.xml.tsx"
import { atom_xml } from "../../../engine/routes/notes/atom.xml.tsx"
import type { site_model } from "../../../engine/load/model.ts"
import { redirects_file } from "../../../engine/routes/_redirects.tsx"
import { SaxesParser } from "saxes"

test("RSS and Atom publish safe, language-specific public note summaries", () => {
    const make = (path: string, lang: string, noindex = false) => ({ path, lang, noindex, name: 'A < B & "C"', info: "<&summary>", node: { attrs: { date: "2026-11-22" } } })
    const model = { config: { base_url: "https://example.com", default_language: "en", site_name: "Site & News", owner: { name: "Owner" } }, build_date: new Date("2026-11-22T00:00:00Z"), pages: [make("/notes/public", "en"), make("/notes/hidden", "en", true), make("/notes/japanese", "ja"), make("/projects/example", "en")] } as unknown as site_model
    for (const xml of [rss_xml(model, "en"), atom_xml(model, "en")]) {
        new SaxesParser({ xmlns: true }).write(xml).close()
        assert(xml.includes("A &lt; B &amp; &quot;C&quot;"))
        assert(xml.includes("https://example.com/notes/public"))
        for (const hidden of ["hidden", "japanese", "projects/example"]) assert(!xml.includes(hidden))
        assert.equal(xml, xml.includes("<rss") ? rss_xml(model, "en") : atom_xml(model, "en"))
    }
    assert(atom_xml(model, "ja").includes("/ja/notes/japanese"))
})


test("published blog bookmarks and subscriptions redirect for every configured language", () => {
    const model = { config: { default_language: "en", languages: { en: {}, ja: {}, fr: {} } } } as unknown as site_model
    const redirects = redirects_file(model)
    for (const prefix of ["", "/ja", "/fr"]) for (const legacy of ["blog", "blogs"]) {
        assert(redirects.includes(`${prefix}/${legacy}   ${prefix}/notes   301`))
        assert(redirects.includes(`${prefix}/${legacy}/*   ${prefix}/notes/:splat   301`))
    }
})
