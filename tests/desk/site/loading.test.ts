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
