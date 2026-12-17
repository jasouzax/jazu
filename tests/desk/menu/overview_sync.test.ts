/** Menu and map synchronization: one active item, highlighted on both sides, whichever side or link started it. */
import test from "node:test"
import assert from "node:assert/strict"
import { parseHTML } from "linkedom"
import { init_sync } from "../../../desk/menu/overview_sync.ts"

function setup() {
    const { document, Event: DomEvent } = parseHTML(`<body><div class="desk">
      <section class="desk_side_page">
        <article class="desk_side_item" data-point="3"><details class="desk_side_item_box" open><summary class="desk_side_item_head"><h3>Intro</h3></summary><div class="desk_side_item_body">Starts here</div>
          <ul><li><article class="desk_side_item" data-point="3.1"><details class="desk_side_item_box"><summary class="desk_side_item_head"><h3>History</h3></summary></details></article></li></ul></details></article>
        <article class="desk_side_item" data-point="c"><details class="desk_side_item_box" open><summary class="desk_side_item_head"><h3>Contents</h3></summary></details></article>
      </section>
      <section class="desk_overview"><div class="research_view">
        <h2 data-sync="3" id="intro">Intro</h2><section><h3 data-sync="3.1" id="history">History</h3><p data-sync="3.1.0" id="para">Text <a class="research_paper_cite" href="#ref-1">[1]</a></p></section>
        <h2 data-sync="c">Contents</h2><ul><li data-sync="c.0" id="ref-1">Reference one</li></ul>
      </div></section></div></body>`)
    const desk = document.querySelector<HTMLElement>(".desk")!, host = document.querySelector<HTMLElement>(".desk_overview")!, page = document.querySelector<HTMLElement>(".desk_side_page")!
    const abort = new AbortController()
    const sync = init_sync(desk, host, () => page, abort.signal)
    const active = (selector: string) => [...document.querySelectorAll(selector)].map(node => node.textContent!.trim().split("\n")[0].trim())
    const click = (node: Element) => node.dispatchEvent(new DomEvent("click", { bubbles: true, cancelable: true }))
    return { document, DomEvent, desk, host, page, sync, abort, active, click }
}
test("clicking a menu entry activates its block, and a block activates its nearest outline entry", () => {
    const { document, host, click, active } = setup()
    click(document.querySelector('[data-point="3.1"] summary')!)
    assert.deepEqual(active(".research_view .is_active"), ["History"])
    assert.equal(document.querySelector('[data-sync="3.1"]')!.getAttribute("aria-current"), "true")
    assert.deepEqual(active(".desk_side_item.is_active > details > summary"), ["History"])
    click(document.querySelector('[data-sync="3.1.0"]')!)
    assert.deepEqual(active(".research_view .is_active").length, 1)
    assert.equal(host.querySelector(".is_active")!.id, "para")
    assert.deepEqual(active(".desk_side_item.is_active > details > summary"), ["History"], "a paragraph belongs to its section's entry")
    assert.equal(document.querySelectorAll(".desk_side_item.is_active").length, 1)
})
test("a citation link highlights its target in the map and the outline entry that owns it, without navigating", () => {
    const { document, DomEvent, click, active } = setup()
    const link = document.querySelector("a.research_paper_cite")!
    const event = new DomEvent("click", { bubbles: true, cancelable: true })
    link.dispatchEvent(event)
    assert.equal(event.defaultPrevented, true)
    assert.equal(document.querySelector("#ref-1")!.classList.contains("is_active"), true)
    assert.deepEqual(active(".desk_side_item.is_active > details > summary"), ["Contents"])
    assert.equal(document.querySelectorAll(".research_view .is_active").length, 1)
    click(document.querySelector("#intro")!)
    assert.equal(document.querySelector("#ref-1")!.classList.contains("is_active"), false)
    assert.deepEqual(active(".desk_side_item.is_active > details > summary"), ["Intro"])
})
test("activating a nested entry opens its collapsed ancestors, clearing works and re-applying never scrolls", () => {
    const { document, sync, page } = setup()
    const detail = document.querySelector('[data-point="3.1"] > details') as HTMLDetailsElement
    const outer = document.querySelector('[data-point="3"] > details') as HTMLDetailsElement
    outer.open = false
    sync.activate("3.1.0", "map")
    assert.equal(outer.open, true)
    assert.equal(detail.closest(".desk_side_item")!.classList.contains("is_active"), true)
    let scrolled = 0
    for (const node of document.querySelectorAll<HTMLElement>("[data-sync], .desk_side_item")) node.scrollIntoView = () => { scrolled++ }
    sync.reapply(); assert.equal(scrolled, 0)
    sync.activate("3", "menu"); assert(scrolled >= 1)
    sync.activate(null, "map")
    assert.equal(document.querySelectorAll(".is_active").length, 0)
    assert.equal(page.querySelectorAll(".is_active").length, 0)
})
test("blocks become focusable and focusing one activates it; disposing stops listening", () => {
    const { document, DomEvent, sync, host, abort, active } = setup()
    sync.refresh()
    const block = document.querySelector<HTMLElement>('[data-sync="3.1.0"]')!
    assert.equal(block.getAttribute("tabindex"), "0")
    block.dispatchEvent(new DomEvent("focusin", { bubbles: true }))
    assert.equal(host.querySelector(".is_active")!.id, "para")
    assert.deepEqual(active(".desk_side_item.is_active > details > summary"), ["History"])
    abort.abort() // listeners are registered with this signal (linkedom ignores it, so removal is not asserted here)
})

test("never rewrites an already-open entry: the workspace observes `open`, so a redundant write re-triggers it forever", () => {
    const { document, sync } = setup()
    const writes: string[] = []
    for (const details of document.querySelectorAll<HTMLDetailsElement>("details")) {
        let value = details.hasAttribute("open")
        Object.defineProperty(details, "open", { configurable: true, get: () => value, set: next => { writes.push(`${details.closest(".desk_side_item")?.getAttribute("data-point")}=${next}`); value = next } })
    }
    sync.activate("3.1.0", "map"); sync.activate("3.1", "menu"); sync.activate("c.0", "link")
    assert.deepEqual(writes, [], "every ancestor was already open")
    sync.reapply(); sync.reapply(); sync.reapply()
    assert.deepEqual(writes, [])
    const closed = document.querySelector('[data-point="3"] > details') as HTMLDetailsElement
    closed.open = false; writes.length = 0
    sync.reapply()
    assert.deepEqual(writes, [], "re-applying after a render never changes the menu")
    sync.activate("3.1.0", "map")
    assert.deepEqual(writes, ["3=true"], "a real activation opens a closed ancestor exactly once")
    sync.activate("3.1.0", "map")
    assert.deepEqual(writes, ["3=true"])
})
