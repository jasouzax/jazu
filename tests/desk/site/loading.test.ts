import { test } from "node:test"
import assert from "node:assert/strict"
import { runInNewContext } from "node:vm"
import { buildSync } from "esbuild"
import { parseHTML } from "linkedom"

test("skeleton capture skips closed descendants and measures visible boxes without redundant style reads", () => {
    const { document } = parseHTML('<html><body><button id="shown">Show</button><details><summary>Closed</summary><button id="closed">Hidden</button><details><summary id="nested">Nested</summary></details></details><div hidden><button id="hidden">Hidden</button></div></body></html>')
    const rectangle = { left: 10, top: 10, right: 40, bottom: 30, width: 30, height: 20 }
    let style_reads = 0
    for (const item of document.querySelectorAll<HTMLElement>("button, summary")) {
        const read = () => { assert(!["closed", "nested", "hidden"].includes(item.id), "Hidden controls must not request layout"); return rectangle }
        item.getClientRects = () => [read()] as unknown as DOMRectList
        item.getBoundingClientRect = () => read() as DOMRect
    }
    const context: any = { document, performance: { now: () => 0 }, innerWidth: 1000, innerHeight: 800,
        getComputedStyle: () => { style_reads++; return { display: "block" } } }
    const source = buildSync({ entryPoints: ["desk/site/loading.ts"], bundle: true, write: false, format: "iife", globalName: "loading", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, context)
    context.loading.capture_skeleton()
    assert.equal(style_reads, 0)
    const placeholders = document.querySelectorAll<HTMLElement>(".loading_placeholder")
    assert.equal(placeholders.length, 2)
    for (const placeholder of placeholders) { assert.equal(placeholder.style.width, "30px"); assert.equal(placeholder.style.height, "20px") }
})

test("page wipes skip hidden targets and do not block navigation on suspended animations", async () => {
    let deadline: (() => void) | undefined, cancelled = false, animated = 0
    const visible = {
        getClientRects: () => [{}], getBoundingClientRect: () => ({ left: 0, top: 0 }),
        animate: () => { animated++; return { finished: new Promise(() => {}), cancel: () => { cancelled = true } } },
    }
    const hidden = { getClientRects: () => [], animate: () => { throw new Error("Hidden target animated") } }
    const context: any = {
        document: { querySelector: () => null, querySelectorAll: () => [hidden, visible] },
        matchMedia: () => ({ matches: false }), innerWidth: 1000, innerHeight: 800,
        setTimeout: (callback: () => void, milliseconds: number) => { assert.equal(milliseconds, 1500); deadline = callback; return 1 },
        clearTimeout: () => {},
    }
    const source = buildSync({ entryPoints: ["desk/site/loading.ts"], bundle: true, write: false, format: "iife", globalName: "loading", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, context)
    const wipe = context.loading.wipe_page("out")
    assert.equal(animated, 1)
    assert(deadline); deadline()
    await wipe.finished
    wipe.cancel()
    assert(cancelled)
})

test("boot reveal makes content interactive before notifying background renderers", async () => {
    const main = { inert: true, setAttribute() {} }, root = { dataset: {} as Record<string, string>, classList: { add() {} }, hasAttribute: () => false }
    let notified = false
    const context: any = {
        window: {}, document: { documentElement: root, querySelector: () => null, querySelectorAll: () => [],
            getElementById: (id: string) => id === "main-content" ? main : null,
            dispatchEvent: () => { assert.equal(main.inert, false); notified = true } },
        matchMedia: () => ({ matches: true }), performance: { now: () => 0 },
        setTimeout: (callback: () => void) => { queueMicrotask(callback); return 1 }, Event: class {},
    }
    const source = buildSync({ entryPoints: ["desk/site/loading.ts"], bundle: true, write: false, format: "iife", globalName: "loading", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, context)
    await context.loading.finish_loading("boot")
    assert(notified)
})

test("suspended page reveal animations cannot keep the document inert", async () => {
    let deadline: (() => void) | undefined, cancelled = false
    const main = { inert: true, setAttribute() {} }, root = { dataset: {} as Record<string, string>, hasAttribute: () => false }
    const target = { animate: () => ({ finished: new Promise(() => {}), cancel: () => { cancelled = true } }) }
    const context: any = {
        window: {}, document: { documentElement: root, querySelector: () => null,
            querySelectorAll: (selector: string) => selector === ".article" ? [] : [target], getElementById: (id: string) => id === "main-content" ? main : null },
        matchMedia: () => ({ matches: false }),
        setTimeout: (callback: () => void, ms: number) => { assert.equal(ms, 1500); deadline = callback; return 1 }, clearTimeout() {},
    }
    const source = buildSync({ entryPoints: ["desk/site/loading.ts"], bundle: true, write: false, format: "iife", globalName: "loading", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, context)
    const finished = context.loading.finish_loading("page")
    assert(deadline); assert.equal(main.inert, true); deadline()
    await finished
    assert.equal(main.inert, false); assert(cancelled)
})

test("hidden signature nodes do not start suspended shrink or entrance animations", async () => {
    const main = { inert: true, setAttribute() {} }, root = { dataset: { signatureIntro: "" } as Record<string, string>, classList: { add() {} }, hasAttribute: (name: string) => name === "data-signature-intro" && root.dataset.signatureIntro !== undefined }
    const logo = { getClientRects: () => [], animate: () => { assert.fail("Hidden branding must not animate") } }
    const context: any = {
        window: { jazu_signature_done: Promise.resolve() }, document: { documentElement: root, querySelector: () => null, querySelectorAll: () => [],
            getElementById: (id: string) => id === "main-content" ? main : id === "head_path_logo" ? logo : null, dispatchEvent() {} },
        matchMedia: () => ({ matches: false }), performance: { now: () => 1000 },
        setTimeout: (callback: () => void) => { queueMicrotask(callback); return 1 }, Event: class {},
    }
    const source = buildSync({ entryPoints: ["desk/site/loading.ts"], bundle: true, write: false, format: "iife", globalName: "loading", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, context)
    await context.loading.finish_loading("boot")
    assert.equal(main.inert, false); assert.equal(root.dataset.signatureIntro, undefined)
})

test("signature drawing has a deadline even when native animation completion is suspended", async () => {
    let deadline: (() => void) | undefined, cancelled = false, current_time = -1
    const tag = { parentElement: { animate: () => ({ finished: new Promise(() => {}), cancel: () => { cancelled = true } }) },
        getAttribute: (name: string) => ({ attributeName: "visibility", to: "visible", begin: "0.2s", dur: "0.1s" } as Record<string, string>)[name] ?? null }
    class Logo {
        pauseAnimations() {}
        setCurrentTime(value: number) { current_time = value }
        querySelectorAll() { return [tag] }
    }
    const logo = new Logo(), context: any = {
        window: {}, SVGSVGElement: Logo, document: { readyState: "complete", documentElement: { hasAttribute: (name: string) => name === "data-signature-intro" }, getElementById: () => logo, querySelector: () => null },
        matchMedia: () => ({ matches: false }), requestAnimationFrame: (callback: () => void) => { queueMicrotask(callback); return 1 },
        setTimeout: (callback: () => void, ms: number) => { assert.equal(Math.round(ms), 1850); deadline = callback; return 1 }, clearTimeout() {},
    }
    const source = buildSync({ entryPoints: ["desk/site/loading.ts"], bundle: true, write: false, format: "iife", globalName: "loading", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, context)
    context.loading.start_signature_intro()
    assert.equal(current_time, 0); assert(deadline); deadline()
    await context.window.jazu_signature_done
    await new Promise(setImmediate)
    assert(cancelled); assert(Math.abs(current_time - .35) < 0.00001)
})

test("boot replays bounded cached geometry for the matching layout without measuring unstyled elements", () => {
    const source = buildSync({ entryPoints: ["desk/site/loading.ts"], bundle: true, write: false, format: "iife", globalName: "loading", platform: "browser" }).outputFiles[0].text
    const run = (raw: string, width = 1000, header = "44") => {
        const { document } = parseHTML("<html><body><main>Content</main></body></html>")
        document.documentElement.getBoundingClientRect = () => { throw new Error("Boot must not measure unstyled content") }
        const context: any = { document, location: new URL("https://example.com/desk/"), performance: { now: () => 0 }, innerWidth: width, innerHeight: 800,
            localStorage: { getItem: (key: string) => key === "jazu_page_shapes" ? raw : header } }
        runInNewContext(source, context); context.loading.capture_boot_skeleton()
        return [...document.querySelectorAll<HTMLElement>(".loading_placeholder")]
    }
    const valid = JSON.stringify({ "/desk|l2": [[.1, .2, .3, .4]], "/desk|l2|h": [[.1, 5, .2, 20]] })
    const boxes = run(valid)
    assert.equal(boxes.length, 2); assert.equal(boxes[0].style.top, "5px"); assert.equal(boxes[0].style.width, "200px")
    assert.ok(Math.abs(parseFloat(boxes[1].style.top) - 195.2) < .00001); assert.equal(boxes[1].style.width, "300px")
    assert.equal(run(valid, 390).length, 0, "another orientation/width profile cannot reuse these rectangles")
    assert.equal(run(valid, 1000, "Infinity")[1].style.top, boxes[1].style.top)
    for (const raw of ["null", "[]", "42", "{", JSON.stringify({ "/desk|l2": 7 }), JSON.stringify({ "/desk|l2": [[0, 0, -1, 1]] }), JSON.stringify({ "/desk|l2": [[0, 0, 1, "1"]] }), JSON.stringify({ "/desk|l2": Array(41).fill([0, 0, 1, 1]) }), " ".repeat(128 * 1024) + "{}"])
        assert.equal(run(raw).length, 0, "invalid optional hints must be ignored")
})
