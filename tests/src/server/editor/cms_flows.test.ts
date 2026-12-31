/* The content manager's requests against a real Editor on a temporary site. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { Editor } from "../../../../src/server/editor/index.ts"
import { new_entry, translate_entry } from "../../../../desk/site/cms_templates.ts"
import { starter_files } from "../../../../desk/site/cms_plugin.ts"
import { zip_blob } from "../../../../desk/window/folder/files.ts"
import { upload_file } from "../../../../desk/site/upload.ts"
import { rules } from "../../../../shared/content/schema.ts"

test("create, translate, publish, add a feature page and change settings", { timeout: 240000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-cms-")), git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim()
    try {
        mkdirSync(join(root, "content"))
        writeFileSync(join(root, ".gitignore"), ".server/\n.cache/\n")
        writeFileSync(join(root, "config.json"), JSON.stringify({ site_name: "Before", languages: { en: {}, ja: {} }, themes: ["basic"], default_theme: "basic" }, null, 2) + "\n")
        writeFileSync(join(root, "content/pages.xml"), '<page path="/" lang="en" name="Home"/>')
        writeFileSync(join(root, "content/theme.xml"), '<theme name="basic"><style>body{color:black}</style></theme>')
        git("init", "-b", "feat/cms-test"); git("config", "user.name", "T"); git("config", "user.email", "t@example.test"); git("add", "."); git("commit", "-m", "fixture")
        const editor = new Editor(root, async () => {})
        const send = (input: object) => editor.command({ path: "/", lang: "en", ...input } as any) as Promise<any>
        const publish = async () => send({ action: "publish", revision: (await send({ action: "drafts" })).revision })

        for (const tag of ["page", "project", "event", "note"]) {
            const entry = new_entry(tag, `New ${tag}`, "en", "2026-12-23", rules[tag].required, new Set())
            for (const starter of entry.starters) await send({ action: "file_write", file: starter.file, text: starter.text })
            await send({ action: "cms_write", block: entry.block })
        }
        const drafted = (await send({ action: "cms_list" })).entries.find((item: any) => item.key === "new-note")
        assert.equal(drafted?.draft, true, "an unpublished entry is listed and marked")
        await publish()
        const listed = await send({ action: "cms_list" })
        assert.equal(listed.entries.find((item: any) => item.key === "new-note").draft, undefined)
        const note = listed.entries.find((item: any) => item.key === "new-note")
        assert(note, "the new note is listed")

        const source = await send({ action: "cms_read", file: note.file, entry: note.index })
        const japanese = translate_entry(source.block, note.file, "ja")
        for (const starter of japanese.starters) await send({ action: "file_write", file: starter.file, text: (await send({ action: "file_read", file: starter.from })).text })
        await send({ action: "cms_write", block: japanese.block })
        await publish()
        assert.equal((await send({ action: "cms_list" })).entries.filter((item: any) => item.key === "new-note").length, 2)

        const upload = await upload_file(input => editor.command(input), zip_blob(Object.entries(starter_files("team_block")).map(([name, text]) => ({ name, data: new TextEncoder().encode(text) }))))
        await send({ action: "package_install", upload, name: "team_block.zip" })
        const page = new_entry("page", "Team", "en", "2026-12-23", rules.page.required, new Set())
        page.block.children.push({ tag: "team_block", attrs: { title: "Team" }, text: "", children: [] })
        await send({ action: "cms_write", block: page.block })
        await publish()

        const build = (await send({ action: "cms_list" })).files.find((item: any) => item.path.endsWith("team-block/build.js")).path
        const script = await send({ action: "file_read", file: build })
        await assert.rejects(send({ action: "file_write", file: build, revision: script.revision, text: "export const render = {" }))
        assert.equal(readFileSync(join(root, build), "utf8"), script.text)

        const settings = await send({ action: "settings_read" })
        await send({ action: "settings_write", revision: settings.revision, text: JSON.stringify({ site_name: "After" }) })
        assert.match(readFileSync(join(root, "config.json"), "utf8"), /"site_name": "After"/)
        assert.equal(git("status", "--porcelain"), "")
    } finally { rmSync(root, { recursive: true, force: true }) }
})
