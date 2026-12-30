import test from "node:test"
import assert from "node:assert/strict"
import { load_site } from "../../../engine/load/model.ts"
import { indexable, page_description } from "../../../engine/seo/model.tsx"
import { load_config } from "../../../shared/config.ts"
import { new_diagnostics } from "../../../shared/diag.ts"

test("only verified tool pages are indexable, each with its own localized description", async () => {
    const root = process.cwd(), model = load_site(root, await load_config(root), new_diagnostics(), new Date())
    for (const lang of ["en", "ja"]) {
        const page = (slug: string) => model.pages.find(item => item.lang === lang && item.path === `/desk/${slug}`)!
        for (const slug of ["png-to-jpeg", "mp4-to-mp3", "mp4-to-webm", "ico-to-png", "csv-to-json", "pdf-merge", "pdf-split", "pdf-rotate", "pdf-to-jpeg", "pdf-to-png", "pdf-to-webp", "image-to-pdf", "image-editor", "audio-editor", "video-trimmer"]) assert.ok(indexable(model, page(slug)), slug)
        for (const slug of ["jpg-to-png", "gif-to-mp3", "pdf-compress", "python", "video-editor"]) assert.equal(indexable(model, page(slug)), false, slug)
        for (const slug of ["image-editor", "audio-editor", "video-trimmer"]) {
            const info = page_description(model, page(slug)); assert.ok(info.length >= 70 && info.length <= 160)
        }
        assert.match(page_description(model, page("audio-editor")), /180/)
        const listed = model.pages.filter(item => item.lang === lang && item.path.startsWith("/desk/") && indexable(model, item))
        assert.equal(new Set(listed.map(item => page_description(model, item))).size, listed.length)
    }
    const source = (slug: string) => model.pages.find(item => item.path === `/desk/${slug}`)!.node.children[0].children[0].attrs.accept
    assert.equal(source("mkv-to-mp3"), "video/x-matroska,.mkv")
    assert.equal(source("jpeg-to-png"), "image/jpeg,.jpeg,.jpg")
    assert.equal(source("pdf-rotate"), "application/pdf,.pdf")
})
