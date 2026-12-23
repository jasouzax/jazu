import { test } from "node:test"
import assert from "node:assert/strict"
import { browser_page_allowed, parse_browser_page } from "../../../../src/server/browser/pages.ts"

test("browser:/// names the browser's own pages; chrome is an alias; the first form is still read", () => {
    assert.deepEqual(parse_browser_page("browser:///extensions"), { page: "extensions", query: "" })
    assert.deepEqual(parse_browser_page("browser://chrome/extensions"), { page: "extensions", query: "" })
    assert.deepEqual(parse_browser_page("browser:///history?q=example"), { page: "history", query: "example" })
    assert.deepEqual(parse_browser_page("browser://history"), { page: "history", query: "" })
    assert.deepEqual(parse_browser_page("browser:///"), { page: "index", query: "" })
    assert.deepEqual(parse_browser_page("browser://chrome"), { page: "index", query: "" })
    assert.equal(parse_browser_page("browser:///settings"), null)
    assert.equal(parse_browser_page("browser:///history/extra"), null)
    assert.equal(parse_browser_page("https:///history"), null)
    assert.equal(parse_browser_page("not a url"), null)
})

const owner = { subject: "owner", owner: true, passkeys: 2, verified: true } as const
const stranger = { subject: "someone", owner: false, passkeys: 2, verified: true } as const

test("the owner may view, change and manage; a stranger may do nothing", () => {
    assert.equal(browser_page_allowed(undefined, owner, "view"), true)
    assert.equal(browser_page_allowed(undefined, owner, "delete"), true)
    assert.equal(browser_page_allowed(undefined, owner, "manage"), true)
    assert.equal(browser_page_allowed(undefined, stranger, "view"), false)
    assert.equal(browser_page_allowed(undefined, null, "view"), false)
})

test("a guest may only view: changing data or running extensions is refused", () => {
    const guest = { guest: true, guest_root: "/shared" }
    assert.equal(browser_page_allowed(guest, null, "view"), true)
    assert.equal(browser_page_allowed(guest, null, "delete"), false)
    assert.equal(browser_page_allowed(guest, null, "manage"), false)
})
