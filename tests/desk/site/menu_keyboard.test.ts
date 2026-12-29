/** Menu focus setup must not alternate geometry reads with tab-stop writes. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { parseHTML } from "linkedom"
import { runInNewContext } from "node:vm"
import { buildSync } from "esbuild"

test("menu setup measures groups before writing and skips descendants of closed disclosures", () => {
    const { document, window } = parseHTML('<html><body><div role="toolbar"><button id="first" tabindex="-1">First</button></div><details><summary>Closed</summary><div role="toolbar"><button id="hidden">Hidden</button></div><div class="desk_side_page"><details><summary id="nested">Nested</summary></details></div></details><div role="toolbar"><button id="last" tabindex="-1">Last</button></div></body></html>')
    const events: string[] = []
    const rectangle = { x: 0, y: 0, width: 1, height: 1, top: 0, right: 1, bottom: 1, left: 0, toJSON: () => ({}) }
    for (const item of document.querySelectorAll<HTMLElement>("button, summary")) {
        item.getClientRects = () => { events.push(`read:${item.id}`); return Object.assign([rectangle], { item: () => rectangle }) }
        const set_attribute = item.setAttribute.bind(item)
        item.setAttribute = (key, value) => { if (key === "tabindex") events.push(`write:${item.id}`); set_attribute(key, value) }
    }
    let observe!: MutationCallback
    const frames: FrameRequestCallback[] = []
    const context: any = { document, Element: window.Element, window: { addEventListener() {} },
        MutationObserver: class { constructor(callback: MutationCallback) { observe = callback } observe() {} },
        requestAnimationFrame(callback: FrameRequestCallback) { frames.push(callback); return 1 } }
    const source = buildSync({ entryPoints: ["desk/site/menu_keyboard.ts"], bundle: true, write: false, format: "iife", globalName: "keyboard", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, context)
    context.keyboard.init_menu_keyboard()
    assert.deepEqual(events.filter(event => event.startsWith("read:")), ["read:first", "read:last"])
    assert(events.indexOf("write:first") > events.indexOf("read:last"))
    assert.equal(document.getElementById("first")!.getAttribute("tabindex"), "0")
    assert.equal(document.getElementById("hidden")!.getAttribute("tabindex"), "-1")
    assert.equal(document.getElementById("nested")!.getAttribute("tabindex"), "-1")
    assert.equal(document.getElementById("last")!.getAttribute("tabindex"), "0")
    events.length = 0
    document.querySelector("details")!.setAttribute("open", "")
    document.dispatchEvent(new window.Event("jazu:page"))
    assert(events.includes("read:hidden")); assert(events.includes("read:nested"))
    assert.equal(document.getElementById("hidden")!.getAttribute("tabindex"), "0")
    assert.equal(document.getElementById("nested")!.getAttribute("tabindex"), "0")
    const paragraph = document.createElement("p")
    observe([{ type: "childList", target: document.body, addedNodes: [paragraph], removedNodes: [] } as unknown as MutationRecord], {} as MutationObserver)
    assert.equal(frames.length, 0, "Unrelated page content must not rescan menu geometry")
    observe([{ type: "attributes", target: document.querySelector("details") } as unknown as MutationRecord], {} as MutationObserver)
    assert.equal(frames.length, 1, "Disclosure ancestors must invalidate keyboard visibility")
    frames.pop()!(0)
    const toolbar = document.createElement("div"); toolbar.setAttribute("role", "toolbar")
    observe([{ type: "childList", target: document.body, addedNodes: [toolbar], removedNodes: [] } as unknown as MutationRecord], {} as MutationObserver)
    assert.equal(frames.length, 1, "New keyboard groups must be initialized")
})
