import { test } from "node:test"
import assert from "node:assert/strict"
import { parseHTML } from "linkedom"
import { icon_map } from "../../../../engine/style/icons.ts"
import { load_config } from "../../../../shared/config.ts"
import { parse_xml } from "../../../../shared/content/xml.ts"
import { to_html } from "../../../../shared/vnode/vnode.tsx"
import { render_window_body } from "../../../../engine/tags/window.tsx"
import type { site_model, page } from "../../../../engine/load/model.ts"

const config = await load_config(process.cwd())
for (const lang of ["en", "ja"]) test(`static folder placeholders serialize translated upload and empty roles (${lang})`, () => {
    const model = { config, resources: new Map(), icons: { start: "E000", icons: icon_map(config.icons) } } as site_model, ctx = { model, page: {} as page, lang, expertise: null }
    const render = (xml: string) => parseHTML(to_html(render_window_body(ctx, { index: 0, label: "Files", icon: "", node: parse_xml(xml, "fixture.xml")[0] }))).document
    const input = render('<window folder accept="image/png"/>')
    assert.equal(input.querySelector("[data-collection-state]")?.getAttribute("data-collection-state"), "upload")
    assert.equal(input.querySelector(".desk_collection_controls input")?.getAttribute("accept"), "image/png")
    assert.equal(input.querySelector(".desk_collection_backdrop > span:not(.desk_collection_icon)")?.textContent, config.languages[lang].drop_file_or_upload)
    assert.equal(input.querySelector(".desk_collection_upload .desk_collection_icon")?.textContent, String.fromCodePoint(parseInt(config.icons.upload, 16)))
    assert.equal(input.querySelector("svg"), null)
    const child = render('<window folder split="1" type="image/jpeg"/>')
    assert.equal(child.querySelector("[data-collection-state]")?.getAttribute("data-collection-state"), "empty")
    assert.equal(child.querySelector(".desk_collection_backdrop > span:not(.desk_collection_icon)")?.textContent, config.languages[lang].collection_empty_convert)
    assert.equal(child.querySelector("input"), null)
    assert.equal(child.querySelector(".desk_collection_backdrop .desk_collection_icon")?.textContent, String.fromCodePoint(parseInt(config.icons.folder_open, 16)))
    assert.equal(child.querySelector("svg"), null)
})
