import { test } from "node:test"
import assert from "node:assert/strict"
import { menu_order, menu_visible, type Menu_Context } from "../../../shared/desk/menus.ts"

test("public pages retain their navigation and communication menus without windows or service access", () => {
    const context: Menu_Context = { site: "/privacy", compute: "wasm", repository: false, sessions: false, authorized: false, windows: 0, options: false }
    const visible = () => menu_order.filter(kind => menu_visible(kind, context))
    assert.deepEqual(visible(), ["sites", "rooms", "computes", "files"])
    context.windows = 1
    assert.deepEqual(visible(), ["sites", "rooms", "computes", "files", "windows"])
    context.compute = "router"; context.repository = true; context.sessions = true
    assert.deepEqual(visible(), ["sites", "rooms", "computes", "windows"])
})
test("project, authorization, repository and focused-window conditions enable menus in their required order", () => {
    const context: Menu_Context = { site: "/projects/jazu/chapter", compute: "server", repository: true, sessions: true, authorized: true, windows: 2, options: true }
    assert.deepEqual(menu_order.filter(kind => menu_visible(kind, context)), ["sites", "overview", "rooms", "people", "computes", "files", "versions", "sessions", "windows", "options"])
    context.site = "/projects"
    assert(!menu_visible("overview", context))
    context.site = "/notes/tutorial/chapter"
    assert(menu_visible("overview", context))
    context.site = "/notes"
    assert(!menu_visible("overview", context))
    context.options = false; assert(!menu_visible("options", context))
    context.authorized = false; assert(!menu_visible("people", context))
    context.repository = false; assert(!menu_visible("versions", context))
    context.compute = "filesystem"; assert(!menu_visible("sessions", context))
})
