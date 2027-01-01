/** Exercise session identity with real flow links; isolate filesystem/DOM services that execution does not use. */
import test from "node:test"
import assert from "node:assert/strict"
import { build } from "esbuild"
import { resolve } from "node:path"
import { runInNewContext } from "node:vm"

test("sessions follow drafts and Save As, separate replacements, and retain orphan views", async () => {
    const stubs = new Map(Object.entries({
        "desk/host/agent.ts": "export const compute_of = () => globalThis.computer",
        "desk/menu/computes.ts": "export const selected_compute = () => globalThis.computer; export const compute_filesystem = () => undefined; export const computes_initialized = async () => {}",
        "desk/fs/opfs.ts": "export const filesystem_initialized = async () => {}",
        "desk/fs/vfs.ts": "export const make_fs = () => { throw Error('Unexpected filesystem access') }",
        "desk/window/collection.ts": "export const collection_entries = owner => owner.uploads || []",
        "desk/kernel/process.ts": "export const kernel = { table: new Map() }; export const kill = () => {}; export const make_stream = () => {}; export const start_process = () => { throw Error('Unexpected execution') }",
    }).map(([path, contents]) => [resolve(path), contents]))
    const output = await build({ stdin: { contents: 'export { local_program } from "./desk/window/development/session.ts"; export { adopt, release_links, forget_edits, announce_edit, accept_save, latest_bytes } from "./desk/plugin/flow.ts"', resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", globalName: "fixture", platform: "browser", plugins: [{ name: "program-identity-services", setup(build) {
        build.onLoad({ filter: /\.ts$/ }, args => stubs.has(args.path) ? { contents: stubs.get(args.path)!, loader: "ts" } : undefined)
    } }] })
    const context: any = { document: new EventTarget(), crypto: globalThis.crypto, Blob, AbortController, setTimeout, clearTimeout, queueMicrotask, computer: "first" }
    runInNewContext(output.outputFiles[0].text, context)
    const { local_program, adopt, release_links, forget_edits, announce_edit, accept_save, latest_bytes } = context.fixture
    const window = (name = "first.html", path = ""): any => ({ name, path, file: new Blob(["<h1>First</h1>"], { type: "text/html" }), mime: "text/html", parent: null, folder_view: false, picks: { mode: false, mime: false, own: false }, el: { closest: () => null, dataset: {} } })
    const owner = window(), view = window()
    adopt(owner, view); view.picks.mode = true
    const first = local_program(owner)
    assert.equal(local_program(view), first)
    view.el.dataset.programAutorun = "save"; view.el.dataset.programOutput = "Published initial output"
    assert.equal(local_program(view), first)
    assert.equal(first.initial_output, "Published initial output")
    assert.equal(first.auto, true)
    assert.equal(first.store.runs(first.key).length, 0, "mounting published output never executes source")
    first.set_auto(false)
    assert.equal(local_program(view).auto, false, "redrawing a view preserves a user-selected execution policy")
    view.el.dataset.programAutorun = "manual"
    assert.equal(local_program(view).auto, false)
    announce_edit(owner, new TextEncoder().encode("<h1>Draft</h1>"))
    owner.path = "file:///home/user/saved.html"
    accept_save(owner, new Blob(["<h1>Draft</h1>"]), latest_bytes(owner))
    assert.equal(local_program(view), first, "Save As retains the running session")
    assert.equal(local_program(window("saved.html", owner.path)), first, "another view of the saved URI attaches to it")
    forget_edits(owner, true); owner.path = ""; owner.file = new Blob(["<h1>Replacement</h1>"])
    const replacement = local_program(owner)
    assert.notEqual(replacement, first, "a new pathless resource gets its own session")
    assert.equal(local_program(view), replacement)
    release_links(owner, false)
    context.computer = "second"
    assert.equal(local_program(view), replacement, "closing the owner retains the original session and Compute")
    forget_edits(view, true); view.path = ""; view.file = new Blob(["<h1>Own resource</h1>"])
    const independent = local_program(view)
    assert.notEqual(independent, replacement)
    assert.equal(independent.computer, "second")
})
