/** A real Editor on a temporary site, answering one JSON command per IPC message. */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { Editor } from "../src/server/editor/index.ts"

const root = mkdtempSync(join(tmpdir(), "jazu-cms-ui-"))
mkdirSync(join(root, "content"))
writeFileSync(join(root, ".gitignore"), ".server/\n.cache/\n")
writeFileSync(join(root, "config.json"), JSON.stringify({ site_name: "Before", languages: { en: {}, ja: {} }, themes: ["basic"], default_theme: "basic" }, null, 2) + "\n")
writeFileSync(join(root, "content/pages.xml"), '<page path="/" lang="en" name="Home"/>')
writeFileSync(join(root, "content/theme.xml"), '<theme name="basic"><style>body{color:black}</style></theme>')
for (const args of [["init", "-b", "feat/cms-ui"], ["config", "user.name", "T"], ["config", "user.email", "t@example.test"], ["add", "."], ["commit", "-m", "fixture"]]) execFileSync("git", ["-C", root, ...args])
const editor = new Editor(root, async () => {})
process.on("message", async ({ id, input }: { id: number, input: any }) => {
    try { process.send!({ id, data: await editor.command(input) }) }
    catch (error) { process.send!({ id, error: (error as Error).message }) }
})
process.on("disconnect", () => { rmSync(root, { recursive: true, force: true }); process.exit() })
process.send!({ ready: true })
