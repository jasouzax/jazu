import { test } from "node:test"
import assert from "node:assert/strict"
import { browser_index_links, browser_page_url, parse_browser_page } from "../../../shared/browser/page_url.ts"

test("the index links to history, downloads and extensions, at the browser:/// addresses", () => {
    assert.deepEqual(browser_index_links(), [
        { name: "history", url: "browser:///history" },
        { name: "downloads", url: "browser:///downloads" },
        { name: "extensions", url: "browser:///extensions" },
    ])
    assert.equal(browser_page_url("index"), "browser:///")
    for (const link of browser_index_links()) assert.deepEqual(parse_browser_page(link.url), { page: link.name, query: "" })
})

test("the index address and the chrome alias are read; other addresses are not browser pages", () => {
    assert.deepEqual(parse_browser_page("browser:///"), { page: "index", query: "" })
    assert.deepEqual(parse_browser_page("browser://chrome/extensions"), { page: "extensions", query: "" })
    assert.equal(parse_browser_page("https://example.com/"), null)
    assert.equal(parse_browser_page("browser:///settings"), null)
})
