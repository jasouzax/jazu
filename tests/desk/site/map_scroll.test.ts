import { test } from "node:test"
import assert from "node:assert/strict"
import { buildSync } from "esbuild"
import { runInNewContext } from "node:vm"

test("covering a map restores its document position without undoing a new fragment navigation", () => {
    let frame: (() => void) | undefined, restored: number | undefined
    const context: any = { scrollY: 720, location: { href: "https://example.com/#expertise" },
        requestAnimationFrame: (callback: () => void) => { frame = callback }, scrollTo: ({ top }: { top: number }) => { restored = top } }
    const source = buildSync({ entryPoints: ["desk/site/map_scroll.ts"], bundle: true, write: false, format: "iife", globalName: "map_scroll", platform: "browser" }).outputFiles[0].text
    runInNewContext(source, context)
    const map = { hidden: false, isConnected: true, getClientRects: () => [{}] }
    context.map_scroll.remember_map_scroll(map)
    context.scrollY = 0
    context.map_scroll.restore_map_scroll(map); frame!()
    assert.equal(restored, 720)
    restored = undefined; context.location.href = "https://example.com/#contact"
    context.map_scroll.restore_map_scroll(map); frame!()
    assert.equal(restored, undefined)
    context.location.href = "https://example.com/#expertise"; map.hidden = true
    context.map_scroll.restore_map_scroll(map); frame!()
    assert.equal(restored, undefined)
})
