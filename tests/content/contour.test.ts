/** Exercise the authored renderer's adaptive quality without a GPU or a second runtime policy. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { runInNewContext } from "node:vm"
import { build } from "esbuild"

test("slow contour frames retain the live canvas and bound quality reduction", async () => {
    const source = resolve("content/themes/default/contour.js")
    const bundle = await build({ stdin: { contents: readFileSync(source, "utf8") + "\nexport { Contour_Map }", resolveDir: dirname(source) }, bundle: true, write: false, format: "iife", globalName: "contour_test", platform: "browser" })
    const stored = new Map<string, string>()
    const scope: any = { window: { requestIdleCallback() {} }, document: { addEventListener() {}, querySelector: () => null }, localStorage: { setItem(key: string, value: string) { stored.set(key, value) } } }
    runInNewContext(bundle.outputFiles[0].text, scope)
    const map = Object.create(scope.contour_test.Contour_Map.prototype)
    let resizes = 0
    Object.assign(map, { config: { max_fps: 60, arena_scale: 0.25 }, adaptive: true, samples: [], last_tick: 0, sim_time: 2, resize() { resizes++ }, go_static() { assert.fail("Measured slowness must retain the live canvas") } })
    for (let frame = 1; frame <= 60; frame++) map.measure_speed(frame * 50)
    assert.equal(map.config.max_fps, 30)
    assert.equal(map.adaptive, true)
    for (let frame = 61; frame <= 120; frame++) map.measure_speed(frame * 50)
    assert.equal(map.config.max_fps, 20)
    assert.equal(map.adaptive, false)
    assert.equal(resizes, 2)
    assert(Math.abs(map.config.arena_scale - 0.1225) < 0.00001)
    assert(Number(stored.get("jazu_bg_slow")) > 0)
    for (let frame = 121; frame <= 240; frame++) map.measure_speed(frame * 50)
    assert.equal(resizes, 2)
})

test("contour initialization waits for reveal and a paint opportunity and respects pause/disposal", async () => {
    const source = resolve("content/themes/default/contour.js")
    const bundle = await build({ stdin: { contents: readFileSync(source, "utf8") + "\nexport { Contour_Map }", resolveDir: dirname(source) }, bundle: true, write: false, format: "iife", globalName: "contour_test", platform: "browser" })
    const listeners = new Map<string, () => void>(), frames = new Map<number, () => void>(), calls: string[] = []
    let loading = true, next = 0
    const canvas = {}, layer = { isConnected: true, querySelector: () => canvas }
    const scope: any = {
        window: {}, document: { querySelector: () => null, documentElement: { hasAttribute: () => loading },
            addEventListener: (name: string, callback: () => void) => listeners.set(name, callback), removeEventListener: (name: string) => listeners.delete(name) },
        requestAnimationFrame: (callback: () => void) => { frames.set(++next, callback); return next },
        cancelAnimationFrame: (id: number) => frames.delete(id),
    }
    runInNewContext(bundle.outputFiles[0].text, scope)
    scope.contour_test.Contour_Map.instance = { canvas, reveal: () => calls.push("reveal"), apply_colors: () => calls.push("colors"), sync_loop: () => calls.push("loop"), frame_request: 0 }
    const handle = scope.contour_test.mount(layer)
    assert.equal(scope.contour_test.mount(layer), handle)
    assert.equal(frames.size, 0)
    loading = false; listeners.get("jazu:background-ready")!()
    const flush = () => { const entry = frames.entries().next().value!; frames.delete(entry[0]); entry[1]() }
    flush(); assert.deepEqual(calls, [])
    handle.pause(); assert.equal(frames.size, 0)
    handle.resume(); flush(); flush(); assert.deepEqual(calls, ["reveal", "colors", "loop"])
    handle.resume(); handle.dispose(); assert.equal(frames.size, 0); assert.equal(listeners.size, 0)
})
