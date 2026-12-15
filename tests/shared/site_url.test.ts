import { test } from "node:test"
import assert from "node:assert/strict"
import { rewrite_site_url, root_prefix, localize_css, absolute_css_urls, page_pathname } from "../../shared/site_url.ts"
import { relativize } from "../../engine/tags/page/relative.ts"
import { jsx, to_html } from "../../shared/vnode/vnode.tsx"

test("root prefix follows the page's directory depth", () => {
    assert.equal(root_prefix("/"), "./")
    assert.equal(root_prefix("/ja/"), "../")
    assert.equal(root_prefix("/projects/web-app/"), "../../")
})

test("assets keep their path and pages gain index.html so file:// can open them", () => {
    assert.equal(rewrite_site_url("/assets/a.css", "../../", "href"), "../../assets/a.css")
    assert.equal(rewrite_site_url("/projects/x", "../", "href"), "../projects/x/index.html")
    assert.equal(rewrite_site_url("/projects/x/?q=1#a", "../", "href"), "../projects/x/index.html?q=1#a")
    assert.equal(rewrite_site_url("/", "./", "href"), "./index.html")
    assert.equal(rewrite_site_url("/ja/", "../", "href"), "../ja/index.html")
    assert.equal(rewrite_site_url("/sitemap.xml", "./", "href"), "./sitemap.xml")
    assert.equal(rewrite_site_url("/assets/media/a.png", "https://x.test/demo/jazu/", "src"), "https://x.test/demo/jazu/assets/media/a.png")
})

test("anchors, absolute URLs, protocol-relative URLs and the API are left alone", () => {
    for (const value of ["#a", "https://example.com/x", "//cdn.example.com/x", "mailto:a@b.c", "api/x", "/api/_/health", "/api"]) assert.equal(rewrite_site_url(value, "../", "href"), value)
})

test("srcset candidates are rewritten one by one", () => {
    assert.equal(rewrite_site_url("/a.png 1x, /b.png 2x", "../", "srcset"), "../a.png 1x, ../b.png 2x")
})

test("page paths hide index.html and trailing slashes", () => {
    assert.equal(page_pathname("/a/b/index.html"), "/a/b")
    assert.equal(page_pathname("/a/b/"), "/a/b")
    assert.equal(page_pathname("/index.html"), "/")
    assert.equal(page_pathname("/"), "/")
})

test("stylesheets resolve url() against their own file", () => {
    const css = `a{background:url("/assets/themes/x/a.png")}b{background:url(/assets/b.png)}c{background:url(data:image/png;base64,AA)}d{filter:url(#f)}`
    assert.equal(localize_css(css, "assets/themes/x/x.css"), `a{background:url("../../../assets/themes/x/a.png")}b{background:url(../../../assets/b.png)}c{background:url(data:image/png;base64,AA)}d{filter:url(#f)}`)
    assert.deepEqual(absolute_css_urls(css), ["/assets/themes/x/a.png", "/assets/b.png"])
})

test("relativize copies the tree, so a vnode shared by two pages gets each page's own prefix", () => {
    const shared = jsx("a", { href: "/projects/x" }, "x")
    const first = to_html(relativize(jsx("div", null, shared), "../"))
    const second = to_html(relativize(jsx("div", null, shared), "../../"))
    assert.equal(first, `<div><a href="../projects/x/index.html">x</a></div>`)
    assert.equal(second, `<div><a href="../../projects/x/index.html">x</a></div>`)
    assert.equal(shared.attrs.href, "/projects/x")
})
