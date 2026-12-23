import test from "node:test"
import assert from "node:assert/strict"
import { media_args } from "../../../desk/conversion/media.ts"

test("WebM uses the VP8 encoder with a quality inside its range", () => {
    for (const [quality, crf] of [["0", "4"], ["23", "23"], ["51", "51"]]) {
        const args = media_args("webm", { media_quality: quality })
        assert.equal(args[args.indexOf("-c:v") + 1], "libvpx")
        assert.equal(args[args.indexOf("-crf") + 1], crf)
    }
})
