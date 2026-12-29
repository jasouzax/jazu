/** Memory's lifecycle defers scene work until the selected theme is interactive. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { build } from "esbuild"

test("prefetched Memory scripts do not start from a radio choice and pending mounts respect pause/disposal", async () => {
    const listeners = new Map<string, () => void>(), frames = new Map<number, () => void>()
    let loading = true, next = 0, enabled = 0
    const root = { dataset: { theme: "default" }, hasAttribute: () => loading }
    const context: any = {
        window: {}, atob, document: { documentElement: root, readyState: "complete", getElementById: () => ({ checked: true }),
            addEventListener: (name: string, callback: () => void) => listeners.set(name, callback) },
        requestAnimationFrame: (callback: () => void) => { frames.set(++next, callback); return next },
        cancelAnimationFrame: (id: number) => frames.delete(id),
    }
    // Replace only the expensive scene entrypoints; exercise the authored scheduling/lifecycle in full.
    const source = readFileSync("content/themes/memory/memory.js", "utf8") + "\nexport function observe_enable(callback) { enable = callback; sync = () => {} }"
    const bundle = await build({ stdin: { contents: source, resolveDir: "content/themes/memory" }, bundle: true, write: false, format: "iife", globalName: "memory_test", platform: "browser" })
    runInNewContext(bundle.outputFiles[0].text, context)
    assert.equal(frames.size, 0)
    context.memory_test.observe_enable(() => { enabled++ })
    const handle = context.memory_test.mount({})
    assert.equal(frames.size, 0)
    root.dataset.theme = "memory"
    listeners.get("jazu:background-ready")!()
    assert.equal(frames.size, 0)
    loading = false; listeners.get("jazu:background-ready")!()
    const flush = () => { const entry = frames.entries().next().value!; frames.delete(entry[0]); entry[1]() }
    flush(); assert.equal(enabled, 0)
    handle.pause(); assert.equal(frames.size, 0)
    handle.resume(); flush(); flush(); assert.equal(enabled, 1)
    handle.resume(); handle.dispose(); assert.equal(frames.size, 0)
    listeners.get("jazu:background-ready")!(); assert.equal(frames.size, 0)
})
