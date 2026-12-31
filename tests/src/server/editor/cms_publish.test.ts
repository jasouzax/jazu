/* Entries made by the content manager appear in a built site. Needs the build assets `make` provides. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { new_entry, translate_entry } from "../../../../desk/site/cms_templates.ts"
import { starter_files } from "../../../../desk/site/cms_plugin.ts"
import { zip_blob } from "../../../../desk/window/folder/files.ts"
import { install_package } from "../../../../src/server/editor/packages.ts"
import { serialize_content } from "../../../../src/server/editor/index.ts"
import { build_site } from "../../../../engine/build/build.ts"
import { rules } from "../../../../shared/content/schema.ts"

test("new entries, translations and a feature page are published", { timeout: 250000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-pub-"))
    mkdirSync(join(root, "content/cms"), { recursive: true })
    writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {}, ja: {} }, default_language: "en", themes: ["basic"], default_theme: "basic" }))
    writeFileSync(join(root, "content/pages.xml"), '<page path="/" lang="en" name="Home"/>')
    writeFileSync(join(root, "content/theme.xml"), '<theme name="basic"><style>body{color:black}</style></theme>')
    await install_package(root, Buffer.from(await zip_blob(Object.entries(starter_files("team_block")).map(([name, text]) => ({ name, data: new TextEncoder().encode(text) }))).arrayBuffer()), "t.zip")
    for (const tag of ["page", "project", "event", "note"]) {
        const entry = new_entry(tag, `Zed ${tag}`, "en", "2026-12-23", rules[tag].required, new Set())
        for (const s of entry.starters) { mkdirSync(join(root, s.file, ".."), { recursive: true }); writeFileSync(join(root, s.file), `# Body of ${tag}\n`) }
        if (tag === "page") entry.block.children.push({ tag: "team_block", attrs: { title: "Our Team" }, text: "", children: [] })
        if (tag === "note") entry.block.children.find(block => block.tag === "research")!.children.push({ tag: "p", attrs: {}, text: "Body of note", children: [] })
        writeFileSync(join(root, `content/cms/entry-${tag}.xml`), serialize_content(entry.block))
        const ja = translate_entry(entry.block, `content/cms/entry-${tag}.xml`, "ja")
        for (const s of ja.starters) { mkdirSync(join(root, s.file, ".."), { recursive: true }); writeFileSync(join(root, s.file), `# Nihongo ${tag}\n`) }
        ja.block.attrs.name = `JA ${tag}`
        if (tag === "note") ja.block.children.find(block => block.tag === "research")!.children[0].text = "Nihongo note"
        writeFileSync(join(root, `content/cms/entry-${tag}-ja.xml`), serialize_content(ja.block))
    }
    await build_site({ root, out: join(root, "dist"), mode: "production", force: false, build_date: new Date(), only_check: false })
    for (const [path, needle] of [["ja/zed-page", "Our Team"], ["ja/projects/zed-project", "Nihongo project"], ["ja/notes/zed-note", "Nihongo note"], ["ja/events/zed-event", "JA event"], ["notes/zed-note", "Body of note"]]) {
        const file = join(root, "dist", path, "index.html")
        assert(existsSync(file), `${path} was built`)
        assert(readFileSync(file, "utf8").includes(needle), `${path} shows ${needle}`)
    }
    rmSync(root, { recursive: true, force: true })
})
