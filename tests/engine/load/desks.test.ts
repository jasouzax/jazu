import { test } from "node:test"
import assert from "node:assert/strict"
import { expand_desks } from "../../../engine/load/desks.ts"
import type { site_model, page } from "../../../engine/load/model.ts"
test("generated desks expose executable conversions and genuine language runtimes only", () => {
    const base: page = { path: "/desk", lang: "en", name: "Desk", info: "", rank: null, noindex: false, icon: "", file: "content/desk.xml", node: { tag: "page", attrs: {}, children: [], text: "", file: "content/desk.xml", line: 1, parent: null } }
    const model = { pages: [base] } as site_model
    expand_desks(model)
    const paths = new Set(model.pages.map(page => page.path))
    for (const path of ["mp4-to-mp3", "gif-to-webm", "csv-to-tsv", "image-editor", "video-compress", "pdf-merge", "pdf-to-jpeg", "pdf-to-png", "pdf-to-webp", "network", "python", "c"]) assert.ok(paths.has(`/desk/${path}`), path)
    for (const path of ["rust", "perl", "java", "docx-to-pdf", "mp3-to-mp4"]) assert.equal(paths.has(`/desk/${path}`), false, path)
    const count = model.pages.length; expand_desks(model); assert.equal(model.pages.length, count)
    assert.equal(model.pages.find(page => page.path === "/desk/pdf-merge")!.node.children[0].children.length, 3)
    assert.equal(model.pages.find(page => page.path === "/desk/image-compress")!.node.children[0].children[1].attrs.type, "image/webp")
    const windows = (slug: string) => model.pages.find(page => page.path === `/desk/${slug}`)!.node.children[0].children
    assert.equal(windows("png-to-pdf")[0].attrs.folder, "true")
    assert.equal(windows("png-to-pdf")[0].attrs.accept, "image/png,.png")
    assert.equal(windows("png-to-jpg")[1].attrs.folder, "true")
    assert.equal(windows("convert").length, 2)
    assert.deepEqual(windows("convert")[1].attrs, { folder: "true", split: "1", view: "true", files: "true", name: "Result", icon: "[window]" })
    assert.deepEqual(windows("edit")[0].attrs, { edit: "true", files: "true", name: "Input files", icon: "[upload]" })
    assert.deepEqual(windows("view")[0].attrs, { view: "true", files: "true", name: "Input files", icon: "[upload]" })
    assert.deepEqual(windows("compare")[1].attrs, { split: "1", files: "true", name: "Updated", icon: "[window]" })
    assert.ok(windows("image-to-pdf")[0].attrs.accept.includes("image/jpeg,.jpeg,.jpg"))
    assert.equal(windows("png-to-jpeg")[0].attrs.type, "image/png")
    for (const page of model.pages.filter(page => page.path.startsWith("/desk/"))) assert.ok(page.icon, page.path)
})
