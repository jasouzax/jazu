import { test } from "node:test"
import assert from "node:assert/strict"
import { image_dimensions } from "../../../desk/conversion/image.ts"
import { image_pdf_page } from "../../../desk/conversion/image_pdf.ts"
test("image sizes preserve ratio for one dimension and enforce allocation limits", () => {
    assert.deepEqual(image_dimensions(100, 50, { image_width: "200", image_rotation: "-90" }), { width: 200, height: 100, rotation: 270, quality: .92 })
    assert.throws(() => image_dimensions(10000, 10000, {}), /megapixels/)
    assert.throws(() => image_dimensions(100, 50, { image_width: "NaN" }), /Invalid/)
    assert.throws(() => image_dimensions(100, 50, { image_rotation: "45" }), /Invalid/)
})

test("image PDF paper sizes preserve aspect ratio inside validated margins", () => {
    assert.deepEqual(image_pdf_page(100, 50, {}), { width: 75, height: 37.5, x: 0, y: 0, image_width: 75, image_height: 37.5 })
    const page = image_pdf_page(100, 50, { pdf_paper: "a4", pdf_margin: "10" })
    assert.equal(page.width, 595.28); assert.equal(page.height, 841.89)
    assert.equal(page.image_width / page.image_height, 2)
    assert.ok(page.x >= 10 * 72 / 25.4 - .001); assert.ok(page.y > page.x)
    const invalid: Record<string, string>[] = [{ pdf_paper: "bogus" }, { pdf_margin: "NaN" }, { pdf_margin: "-1" }, { pdf_margin: "101" }]
    for (const options of invalid) assert.throws(() => image_pdf_page(100, 50, options))
})
