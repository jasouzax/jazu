import { test } from "node:test"
import assert from "node:assert/strict"
import { browser_api_path, browser_change_path, browser_index_links, browser_page_url, parse_browser_page } from "../../../shared/browser/page_url.ts"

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

test("the page API paths name the computer, and the node only when there is one", () => {
    assert.equal(browser_api_path("history", "child-1"), "/api/_/browser/pages/history?computer=child-1")
    assert.equal(browser_api_path("history", "child-1", "node-a", "example"), "/api/_/browser/pages/history?computer=child-1&node=node-a&q=example")
    assert.equal(browser_change_path("child-1"), "/api/_/browser/change?computer=child-1")
    assert.equal(browser_change_path("child-1", "node-a"), "/api/_/browser/change?computer=child-1&node=node-a")
})
