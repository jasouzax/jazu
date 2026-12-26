import { test } from "node:test"
import assert from "node:assert/strict"
;(globalThis as any).location = { origin: "http://127.0.0.1:3000", href: "http://127.0.0.1:3000/desk" }
const { site_address } = await import("../../../desk/server/windows.ts")

test("addresses typed for the Host Computer become sites; files stay files", () => {
    assert.equal(site_address("google.com"), "https://google.com")
    assert.equal(site_address("  www.example.org/path?q=1 "), "https://www.example.org/path?q=1")
    assert.equal(site_address("https://google.com"), "https://google.com")
    assert.equal(site_address("http://example.com:8080/x"), "http://example.com:8080/x")
    assert.equal(site_address("localhost:3000"), "http://localhost:3000")
    assert.equal(site_address("127.0.0.1:4000/path"), "http://127.0.0.1:4000/path")
    for (const file of ["notes.md", "photo.png", "script.js", "/home/user/a.txt", "file:///C:/x.txt", "C:/Users/a.txt", "hello world.com", "", "noext", "folder/page.html"]) assert.equal(site_address(file), null, file)
    assert.equal(site_address("http://127.0.0.1:3000/desk"), null, "the desktop's own pages are not a live site")
})
