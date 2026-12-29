import { test } from "node:test"
import assert from "node:assert/strict"
import { runInNewContext } from "node:vm"
import { buildSync } from "esbuild"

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
