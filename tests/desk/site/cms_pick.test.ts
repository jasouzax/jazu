import { test } from "node:test"
import assert from "node:assert/strict"
import { files_for } from "../../../desk/site/cms_pick.ts"

test("image fields offer only images", () => {
    const paths = ["content/a.PNG", "content/b.md", "content/c.mp3"]
    assert.deepEqual(files_for("cover", paths), ["content/a.PNG"])
    assert.deepEqual(files_for("audio", paths), ["content/c.mp3"])
    assert.deepEqual(files_for("src", paths), paths)
})
