/* Async browser pages reject stale reads, keep record text inert and display failed writes. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { parseHTML } from "linkedom"
import { browser_page_element } from "../../../desk/window/browser_page.ts"
import type { Browser_Page_Result } from "../../../shared/browser/data.ts"

const flush = async () => { for (let index = 0; index < 6; index++) await Promise.resolve() }
const history = (title: string): Browser_Page_Result => ({ ok: true, page: "history", entries: [{ id: "visit", title, url: "https://example.com/", visited: 1 }] })

test("newer history queries win, aborted views stay untouched, and titles remain text", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "document"), { document, Event } = parseHTML('<html lang="en"><body></body></html>')
    Object.defineProperty(globalThis, "document", { value: document, configurable: true })
    try {
        const reads: { query?: string, resolve: (value: Browser_Page_Result) => void }[] = []
        const controller = new AbortController()
        const root = browser_page_element("history", () => {}, {
            read: (_page, query) => new Promise(resolve => reads.push({ query, resolve })),
            change: async () => {},
        }, "first", controller.signal)
        const input = root.querySelector("input")!
        input.value = "latest"; input.dispatchEvent(new Event("input"))
        assert.deepEqual(reads.map(read => read.query), ["first", "latest"])
        reads[1].resolve(history("<img src=x onerror=alert(1)>")); await flush()
        reads[0].resolve(history("Stale result")); await flush()
        assert(root.textContent?.includes("<img src=x onerror=alert(1)>"))
        assert.equal(root.querySelector("img"), null)
        assert(!root.textContent?.includes("Stale result"))
        input.value = "aborted"; input.dispatchEvent(new Event("input"))
        controller.abort(); reads[2].resolve(history("Disposed result")); await flush()
        assert(!root.textContent?.includes("Disposed result"))
    } finally { if (original) Object.defineProperty(globalThis, "document", original); else Reflect.deleteProperty(globalThis, "document") }
})

test("failed extension changes restore the checkbox and report an error without an unhandled rejection", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "document"), { document, Event } = parseHTML('<html lang="en"><body></body></html>')
    Object.defineProperty(globalThis, "document", { value: document, configurable: true })
    try {
        const root = browser_page_element("extensions", () => {}, {
            read: async () => ({ ok: true, page: "extensions", entries: [{ id: "extension", name: "Fixture", version: "1", enabled: true }] }),
            change: async () => { throw new Error("Write refused") },
        })
        await flush()
        const input = root.querySelector("input")!
        input.checked = false; input.dispatchEvent(new Event("change"))
        await flush()
        assert.equal(input.checked, true)
        assert.equal(input.disabled, false)
        assert.equal(root.querySelector('[role="status"]')?.textContent, "Write refused")
    } finally { if (original) Object.defineProperty(globalThis, "document", original); else Reflect.deleteProperty(globalThis, "document") }
})
