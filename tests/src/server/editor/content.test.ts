/* Content manager, packages and private plugin services: what the owner can change without editing content/ by hand. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { deflateRawSync } from "node:zlib"
import { Editor } from "../../../../src/server/editor/index.ts"
import { unzip } from "../../../../src/server/editor/zip.ts"
import { build_site } from "../../../../engine/build/build.ts"
import type { Editor_Command } from "../../../../shared/content/editor.ts"

function fixture(ignore_content = false) {
    const root = mkdtempSync(join(tmpdir(), "jazu-cms-")), content = join(root, "content")
    mkdirSync(content)
    writeFileSync(join(root, ".gitignore"), `.server/\n.cache/\ndist*/\n${ignore_content ? "content/\n" : ""}`)
    writeFileSync(join(root, "config.json"), JSON.stringify({ languages: { en: {} }, default_language: "en", themes: "all", default_theme: "basic" }))
    writeFileSync(join(content, "pages.xml"), '<page path="/" lang="en" name="Home"><hero name="Home"/></page>\n\n<!-- kept -->\n<page path="/about" lang="en" name="About"><hero name="About"/></page>\n')
    writeFileSync(join(content, "theme.xml"), '<theme name="basic"><style>body{color:black}</style></theme>')
    const git = (args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim()
    git(["init", "-b", "feat/cms-test"]); git(["config", "user.name", "Editor Test"]); git(["config", "user.email", "editor@example.test"])
    git(["add", "."]); git(["commit", "-m", "fixture"])
    return { root, git, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

function archive(files: Record<string, string>): Buffer {
    const locals: Buffer[] = [], central: Buffer[] = []
    let offset = 0
    for (const [name, text] of Object.entries(files)) {
        const data = Buffer.from(text), packed = deflateRawSync(data), title = Buffer.from(name)
        const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(title.length, 26)
        const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(offset, 42)
        locals.push(local, title, packed); central.push(entry, title); offset += 30 + title.length + packed.length
    }
    const directory = Buffer.concat(central), end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16)
    return Buffer.concat([...locals, directory, end])
}

const run = (editor: Editor, input: Record<string, unknown>) => editor.command({ path: "/", lang: "en", ...input } as Editor_Command) as Promise<any>
let uploads = 0
async function send(editor: Editor, bytes: Buffer): Promise<string> {
    const upload = `00000000-0000-0000-0000-${String(++uploads).padStart(12, "0")}`
    await run(editor, { action: "upload", upload, offset: 0, data: bytes.toString("base64") })
    return upload
}
const install = async (editor: Editor, name: string, files: Record<string, string>) => run(editor, { action: "package_install", name, upload: await send(editor, archive(files)) })
const publish = async (editor: Editor) => run(editor, { action: "publish", revision: (await run(editor, { action: "drafts" })).revision })
function every_file(directory: string): string[] {
    return readdirSync(directory).flatMap(name => { const path = join(directory, name); return statSync(path).isDirectory() ? every_file(path) : [path] })
}

const shop = {
    "shop/plugin.xml": '<plugin id="shop" version="1" build="build.ts" style="shop.css" layouts="menu_card">\n  <component tag="product" label="Product" fields="title, cover:file, sold:bool" required="title"/>\n</plugin>\n<print name="menu_card" lang="en"/>',
    "shop/build.ts": 'export const render = { product: (node: any, h: any) => `<h2>${h.escape(node.attrs.title)}</h2>` }\nexport const prints = { menu_card: (data: any, h: any) => `<h1>Menu of ${h.escape(data.attrs.name)}</h1>` }\n',
    "shop/shop.css": ".plugin_component_product{color:red}",
}
const people = {
    "people/plugin.xml": '<plugin id="people" name="secretpeople" version="1" private="true" client="client.js" server="server.js"/>',
    "people/client.js": 'export function mount(api) { api.menu("secretclient") }',
    "people/server.js": 'import { writeFileSync, readFileSync, existsSync, copyFileSync } from "node:fs"\nimport { join } from "node:path"\nexport const methods = {\n  add({ name }, { data }) { const file = join(data, "list.json"), list = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []; list.push(name); writeFileSync(file, JSON.stringify(list)); return list },\n  keep({ upload }, ctx) { copyFileSync(ctx.upload(upload), join(ctx.data, "photo")); return true },\n  secrets() { return Object.keys(process.env).filter(key => /SECRET|TOKEN/.test(key)) },\n}\n',
}

test("entries are created, edited and deleted without disturbing their neighbours", async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        const listed = await run(editor, { action: "cms_list" })
        const about = listed.entries.find((entry: any) => entry.key === "/about")
        const read = await run(editor, { action: "cms_read", file: about.file, entry: about.index })
        await run(editor, { action: "cms_write", file: about.file, entry: about.index, revision: read.revision, xml: '<page path="/about" lang="en" name="Changed"><hero name="Changed"/></page>' })
        const made = await run(editor, { action: "cms_write", block: { tag: "project", attrs: { id: "beta", name: "Beta", date: "2026", lang: "en" }, text: "", children: [] } })
        assert.match(made.file, /^content\/cms\/entry-/)
        await publish(editor)
        const source = readFileSync(join(f.root, "content/pages.xml"), "utf8")
        assert.match(source, /name="Home"/); assert.match(source, /<!-- kept -->/); assert.match(source, /name="Changed"/)
        assert.equal(f.git(["status", "--porcelain"]), "")
        const again = await run(editor, { action: "cms_read", file: made.file, entry: 0 })
        await run(editor, { action: "cms_write", file: made.file, entry: 0, revision: again.revision, remove: true })
        await publish(editor)
        assert(!existsSync(join(f.root, made.file)))
        await assert.rejects(run(editor, { action: "cms_write", xml: '<theme name="x"/>' }), /exactly one/)
        await assert.rejects(run(editor, { action: "cms_write", xml: '<page path="/bad" lang="en" name="Bad"><nonsense/></page>' }))
        await assert.rejects(run(editor, { action: "file_write", file: "content/../config.json", text: "{}" }), /Unsafe|XML/)
    } finally { f.cleanup() }
})

test("only the site owner reaches content, packages and plugin services", async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        for (const action of ["cms_list", "file_write", "package_install", "upload", "plugins", "plugin"]) {
            await assert.rejects(run(editor, { action, actor: "friend@example.test" }), /site owner/)
            await assert.rejects(run(editor, { action, target: "research" }), /site owner/)
        }
    } finally { f.cleanup() }
})

test("an uploaded package adds components and print layouts, is replaced in place and rolls back when broken", { timeout: 120000 }, async () => {
    const f = fixture()
    try {
        const editor = new Editor(f.root, async () => {})
        await install(editor, "shop.zip", shop)
        assert(existsSync(join(f.root, "content/packages/plugin-shop/plugin.xml")))
        const schema = await run(editor, { action: "cms_schema" })
        assert(schema.components.product); assert(schema.rules.page.children.includes("product"))
        await run(editor, { action: "cms_write", xml: '<page path="/menu" lang="en" name="Card" print="menu_card"><hero name="Card"/><product title="Tea &amp; cake"/></page>' })
        await publish(editor)
        await build_site({ root: f.root, out: join(f.root, "dist"), mode: "production", force: true, build_date: new Date(), only_check: false })
        const html = readFileSync(join(f.root, "dist/menu/index.html"), "utf8")
        assert.match(html, /<h2>Tea &amp; cake<\/h2>/); assert.match(html, /Menu of Card/); assert.match(html, /\/assets\/plugins\/[0-9a-f]+\.css/)
        const before = readFileSync(join(f.root, "content/packages/plugin-shop/build.ts"), "utf8"), head = f.git(["rev-parse", "HEAD"])
        await assert.rejects(install(editor, "shop.zip", { ...shop, "shop/build.ts": "export const render = (" }))
        assert.equal(readFileSync(join(f.root, "content/packages/plugin-shop/build.ts"), "utf8"), before)
        await assert.rejects(run(editor, { action: "package_remove", package: "content/packages/plugin-shop" }))
        assert(existsSync(join(f.root, "content/packages/plugin-shop/plugin.xml")))
        await assert.rejects(run(editor, { action: "package_remove", package: "content/theme.xml" }), /default theme/)
        assert(existsSync(join(f.root, "content/theme.xml")))
        assert.equal(f.git(["rev-parse", "HEAD"]), head)
        await assert.rejects(install(editor, "bad.zip", { "page.xml": '<page path="/x" lang="en" name="X"/>' }), /only/)
    } finally { f.cleanup() }
})

test("a private plugin in ignored content serves the owner and leaves nothing in the published site", { timeout: 120000 }, async () => {
    const f = fixture(true)
    try {
        f.git(["rm", "-r", "--cached", "-q", "--ignore-unmatch", "content"])
        const editor = new Editor(f.root, async () => {})
        try {
            const head = f.git(["rev-parse", "HEAD"])
            await install(editor, "people.zip", people)
            assert.equal(f.git(["ls-files", "content"]), "")
            assert.deepEqual((await run(editor, { action: "plugins" })).plugins, [{ id: "people", name: "secretpeople", client: true }])
            assert.match((await run(editor, { action: "plugin_client", plugin: "people" })).code, /jazu_plugin/)
            assert.deepEqual((await run(editor, { action: "plugin", plugin: "people", method: "add", params: { name: "Ada" } })).value, ["Ada"])
            const upload = await send(editor, Buffer.from("image"))
            await run(editor, { action: "plugin", plugin: "people", method: "keep", params: { upload } })
            assert.equal(readFileSync(join(f.root, ".server/plugins/people/photo"), "utf8"), "image")
            process.env.JAZU_TEST_SECRET = "no"
            editor.plugins.close()
            assert.deepEqual((await run(editor, { action: "plugin", plugin: "people", method: "secrets" })).value, [])
            await assert.rejects(run(editor, { action: "plugin", plugin: "people", method: "toString" }), /Unknown plugin method/)
            await run(editor, { action: "file_write", file: "content/notes.txt", text: "note" })
            assert.equal(f.git(["rev-parse", "HEAD"]), head)
            await publish(editor)
            assert.equal((await run(editor, { action: "drafts" })).pending, 0)
            await build_site({ root: f.root, out: join(f.root, "dist"), mode: "production", force: true, build_date: new Date(), only_check: false })
            for (const file of every_file(join(f.root, "dist"))) assert.doesNotMatch(readFileSync(file, "utf8"), /secretpeople|secretclient|list\.json/, file)
        } finally { delete process.env.JAZU_TEST_SECRET; editor.plugins.close() }
    } finally { f.cleanup() }
})

test("archives with traversal or hidden paths are refused", () => {
    for (const name of ["../escape", "a/../../b", ".env", "a\\b"]) assert.throws(() => unzip(archive({ [name]: "x" })), /Unsafe path/)
    assert.throws(() => unzip(Buffer.from("not a zip at all, just text padding here")), /Not a ZIP/)
})

test("a project that was never published is previewed with the Overview and research print stylesheets", { timeout: 120000 }, async () => {
    const f = fixture()
    try {
        writeFileSync(join(f.root, "content", "print.xml"), '<print name="research" lang="*" layout="research" size="a4" print="overview"/>')
        const editor = new Editor(f.root, async () => {})
        await build_site({ root: f.root, out: join(f.root, "dist"), mode: "production", force: true, build_date: new Date(), only_check: false })
        await run(editor, { action: "cms_write", xml: '<project id="draft" name="Draft" date="2026" lang="en"><research/></project>' })
        const preview = await run(editor, { action: "preview", path: "/projects/draft" })
        const sheet = preview.payload.styles.find((style: any) => style.href.includes("research-screen"))
        assert(sheet && existsSync(join(f.root, "dist", sheet.href)))
        const print = preview.payload.styles.find((style: any) => style.media === "print")
        assert(print && existsSync(join(f.root, "dist", print.href)), "Ctrl+P on a draft needs the research paper layout")
    } finally { f.cleanup() }
})
