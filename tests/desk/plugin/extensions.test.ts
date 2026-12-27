/* Exercise the real plugin lifecycle with DOM and owner-service test fixtures. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { build } from "esbuild"
import { parseHTML } from "linkedom"

async function fixture(code: string) {
    const { window, document } = parseHTML(`<html lang="en"><body><div class="desk"><aside class="desk_side"><ul class="desk_side_tabs_ul"><li id="before"></li><li id="people"><details class="desk_side_tabs_drop" data-path="desk:people"><summary><span class="desk_menu_tab_icon">P</span></summary></details></li><li id="after"></li></ul><div class="desk_side_page" data-path="desk:people"></div></aside></div></body></html>`)
    const globals = globalThis as any, previous = new Map<string, PropertyDescriptor | undefined>()
    let owner = true
    const key = "__jazu_extension_fixture"
    const values: Record<string, unknown> = {
        document, window, HTMLElement: window.HTMLElement, Event: window.Event,
        [key]: { state: { windows: [], data: {} }, get_auth: async () => ({ user: owner ? { role: "owner" } : null }),
            command: async (input: any) => input.action === "plugins" ? { plugins: [{ id: "people", client: true }] } : { code },
            plugin_registry: async () => [] },
    }
    for (const [name, value] of Object.entries(values)) {
        previous.set(name, Object.getOwnPropertyDescriptor(globals, name))
        Object.defineProperty(globals, name, { value, writable: true, configurable: true })
    }
    const result = await build({ entryPoints: ["desk/plugin/extensions.ts"], bundle: true, write: false, platform: "node", format: "cjs", plugins: [{
        name: "plugin-services", setup(build) {
            build.onResolve({ filter: /.*/ }, args => args.importer.endsWith("desk/plugin/extensions.ts") || args.importer.endsWith("desk\\plugin\\extensions.ts") ? { path: args.path, namespace: "fixture" } : undefined)
            build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: `const f=globalThis.${key}; export const state=f.state, get_auth=f.get_auth, command=f.command, plugin_registry=f.plugin_registry; export const new_window=()=>{}, focus_window=()=>{}, close_window=()=>{}, render_window=()=>{}, upload_file=()=>{}, load_script=()=>{};` }))
        },
    }] })
    const module = { exports: {} as any }
    new Function("module", "exports", result.outputFiles[0].text)(module, module.exports)
    const desk = document.querySelector(".desk")!, original = document.querySelector("#people")!, panel = document.querySelector('.desk_side_page[data-path="desk:people"]')!
    const flush = async () => { await new Promise(resolve => setImmediate(resolve)) }
    const dispose = module.exports.init_extensions(desk)
    await flush()
    return { document, original, panel, flush, dispose, async sign_in(value: boolean) { owner = value; document.dispatchEvent(new window.Event("jazu:auth")); await flush() },
        cleanup() { dispose(); for (const [name, descriptor] of previous) descriptor ? Object.defineProperty(globals, name, descriptor) : delete globals[name] },
    }
}

const plugin = `const jazu_plugin={mount(api){api.menu("Private people");return ()=>{}}}`

test("private People menus restore the same built-in nodes and listeners on every sign-out", async () => {
    const f = await fixture(plugin)
    try {
        let clicks = 0
        f.original.addEventListener("click", () => clicks++)
        for (let i = 0; i < 3; i++) {
            assert.equal(f.document.querySelector("#people"), null)
            assert(f.document.querySelector('[data-path="plugin:people"]'))
            await f.sign_in(false)
            assert.equal(f.document.querySelector("#people"), f.original)
            assert.equal(f.document.querySelector('.desk_side_page[data-path="desk:people"]'), f.panel)
            assert.deepEqual([...f.original.parentElement!.children].map(node => node.id), ["before", "people", "after"])
            f.original.dispatchEvent(new Event("click"))
            assert.equal(clicks, i + 1)
            await f.sign_in(true)
        }
        f.dispose()
        assert.equal(f.document.querySelector("#people"), f.original)
        assert.equal(f.document.querySelector('[data-path="plugin:people"]'), null)
    } finally { f.cleanup() }
})

test("a failed mount rolls back its menu and can be retried", async t => {
    const warning = t.mock.method(console, "warn", () => {})
    const f = await fixture(`const jazu_plugin={mount(api){api.menu("Private people");throw new Error("fixture mount failure")}}`)
    try {
        assert.equal(f.document.querySelector("#people"), f.original)
        await f.sign_in(true)
        assert.equal(f.document.querySelector("#people"), f.original)
        assert.equal(f.document.querySelector('[data-path="plugin:people"]'), null)
        assert.equal(warning.mock.callCount(), 2)
        assert.match(String(warning.mock.calls[0].arguments[0]), /failed to start/)
    } finally { f.cleanup() }
})

test("a failing plugin disposer cannot prevent built-in menu restoration", async t => {
    const warning = t.mock.method(console, "warn", () => {})
    const f = await fixture(`const jazu_plugin={mount(api){api.menu("Private people");return ()=>{throw new Error("fixture disposal failure")}}}`)
    try {
        await f.sign_in(false)
        assert.equal(f.document.querySelector("#people"), f.original)
        assert.equal(f.document.querySelector('.desk_side_page[data-path="desk:people"]'), f.panel)
        assert.equal(warning.mock.callCount(), 1)
        assert.match(String(warning.mock.calls[0].arguments[0]), /cleanup failed/)
    } finally { f.cleanup() }
})
