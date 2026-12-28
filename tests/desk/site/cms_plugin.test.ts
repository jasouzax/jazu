import { test } from "node:test"
import assert from "node:assert/strict"
import { plugin_tag, starter_files } from "../../../desk/site/cms_plugin.ts"
import { zip_blob } from "../../../desk/window/folder/files.ts"
import { unzip } from "../../../src/server/editor/zip.ts"

test("a starter never reuses an installed plugin's id", () => {
    assert.equal(plugin_tag("Team", [], []), "team_block")
    assert.equal(plugin_tag("Team", ["plugin:team_block"], ["team_block2"]), "team_block3")
    assert.equal(plugin_tag("日本", [], []), "custom_block")
})
test("the server can read a starter without an unused browser runtime", async () => {
    const files = starter_files("team_block")
    assert.equal(files["client.js"], undefined)
    assert.doesNotMatch(files["plugin.xml"], /client=/)
    const archive = zip_blob(Object.entries(files).map(([name, text]) => ({ name, data: new TextEncoder().encode(text) })))
    const read = unzip(Buffer.from(await archive.arrayBuffer()))
    assert.deepEqual(Object.fromEntries([...read].map(([name, data]) => [name, data.toString("utf8")])), files)
})
