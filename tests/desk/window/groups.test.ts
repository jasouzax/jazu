/** Group policy follows stylesheet/viewport lifecycle without forcing style resolution on every arrangement. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { runInNewContext } from "node:vm"
import { resolve } from "node:path"
import { build } from "esbuild"
import { parseHTML } from "linkedom"

test("grouping caches policy across layouts and invalidates it when CSS activates or the viewport/theme changes", async () => {
    const owner = resolve("desk/index.ts")
    const output = await build({ stdin: { contents: 'export { init_groups } from "./desk/window/groups.ts"; export { group_hooks } from "./desk/index.ts"', resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", globalName: "fixture", platform: "browser", plugins: [{ name: "group-platform", setup(build) {
        build.onLoad({ filter: /\.ts$/ }, args => args.path === owner ? { contents: 'export const state=globalThis.groupState,group_hooks={};export function schedule_layout(){globalThis.scheduled++} export const arrange=()=>{},swap_cell=()=>{},compact_desk=()=>false,close_window=()=>{},new_window=()=>null,focus_window=()=>{},dock_window=()=>{},label_of=()=>"",window_of=()=>null', loader: "ts" } : undefined)
    } }] })
    const { document, window } = parseHTML("<html><body><div id='desk'></div></body></html>"), events = new Map<string, (() => void)[]>()
    let policy = "", reads = 0
    const item = { id: 1, el: document.createElement("section"), minimized: true, hidden: false, stacked: false }
    const embedded = { ...item, id: 2, el: document.createElement("section") }
    embedded.el.setAttribute("data-overview-window", "example")
    const state = { desk: null as HTMLElement | null, windows: [item, embedded], focused: null }
    const context: any = { document, MutationObserver: window.MutationObserver, groupState: state, scheduled: 0,
        getComputedStyle: () => { reads++; return { getPropertyValue: () => policy } },
        addEventListener: (name: string, callback: () => void) => events.set(name, [...(events.get(name) || []), callback]) }
    runInNewContext(output.outputFiles[0].text, context)
    const { init_groups, group_hooks } = context.fixture; init_groups()
    group_hooks.arrange(); assert.equal(reads, 0)
    state.desk = document.getElementById("desk")
    for (let i = 0; i < 5; i++) group_hooks.arrange()
    assert.equal(reads, 1); assert.equal(item.minimized, true)
    policy = "1"; document.dispatchEvent(new window.Event("jazu:background-ready")); group_hooks.arrange()
    assert.equal(reads, 2); assert.equal(item.minimized, false, "activation applies the grouping policy")
    assert.equal(embedded.minimized, true, "embedded paper windows stay outside desktop grouping")
    for (let i = 0; i < 5; i++) group_hooks.arrange()
    assert.equal(reads, 2)
    policy = ""; item.minimized = true
    for (const callback of events.get("resize") || []) callback()
    group_hooks.arrange(); assert.equal(reads, 3); assert.equal(item.minimized, true)
    policy = "1"; document.documentElement.dataset.theme = "vscodium"
    await new Promise(setImmediate)
    group_hooks.arrange(); assert.equal(reads, 4); assert.equal(item.minimized, false)
    const link = document.createElement("link"); link.dataset.themeCss = "vscodium"; document.head.append(link)
    link.dispatchEvent(new window.Event("load", { bubbles: true })); group_hooks.arrange()
    assert.equal(reads, 5)
})
