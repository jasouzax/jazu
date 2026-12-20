import { test, expect, type Page } from "./desk_fixture.ts"

test("resource membership controls remain usable on a phone", async ({ page }) => {
    const api = await setup(page)
    api.resources.push({
        key: "node:pc",
        node: "pc",
        rights: { read: true, write: true, execute: true },
        manage: true,
        policy: { owners: ["eva@jasouza.com"], members: { "john@ppl.jasouza.com": "r" } },
        revision: 0,
        base_revision: "base"
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/desk")
    await page.locator("#head_menu > summary").click()
    await page.locator("#head_account > summary").click()
    await page.getByRole("button", { name: "Resource access", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Resource access", exact: true }),
        group = dialog.getByRole("group", { name: "pc", exact: true })
    await expect(group.getByLabel("Member account or subject", { exact: true })).toBeVisible()
    const bounds = await dialog.boundingBox()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
    await group.getByRole("button", { name: "Add member", exact: true }).click()
    await expect(group.getByLabel("Member account or subject", { exact: true })).toHaveCount(2)
    await dialog.locator(".desk_dialog_close").click()
    await expect(dialog).toHaveCount(0)
})
async function setup(page: Page, signed = true, sessionReady?: Promise<void>) {
    let user = signed ? { email: "eva@jasouza.com", name: "Eva", role: "client", account: true } : null
    const calls: { path: string; body: any }[] = [],
        resources: any[] = []
    await page.route("**/api/_/session*", async (route) => {
        await sessionReady
        return route.fulfill({ json: { user, csrf: user ? "csrf" : "", google_enabled: true, jazu_enabled: true } })
    })
    await page.route("**/api/_/server", (route) =>
        route.fulfill({ json: { online: true, owner: false, compute_access: false, snapshot: null, stale: false } })
    )
    await page.route("**/api/_/resources", (route) => route.fulfill({ json: { resources } }))
    await page.route("**/api/_/auth/accounts/*", async (route) => {
        const body = route.request().postDataJSON(),
            path = new URL(route.request().url()).pathname
        calls.push({ path, body })
        user = { email: "eva@jasouza.com", name: "Eva", role: "client", account: true }
        return route.fulfill({ json: { signed_in: true } })
    })
    return { calls, resources }
}
test("JAZU login submits its own account credentials and updates the account menu", async ({ page }) => {
    const api = await setup(page, false)
    await page.goto("/desk")
    await page.locator("#head_account > summary").click()
    await page.getByRole("button", { name: "Sign in with JAZU", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Sign in with JAZU", exact: true })
    await dialog.getByLabel("Account address", { exact: true }).fill("eva@jasouza.com")
    await dialog.getByLabel("Password", { exact: true }).fill("a private password chosen by Eva")
    await dialog.getByRole("button", { name: "Login", exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(api.calls[0]).toEqual({
        path: "/api/_/auth/accounts/login",
        body: { address: "eva@jasouza.com", password: "a private password chosen by Eva" }
    })
    await page.locator("#head_account > summary").click()
    await expect(page.getByRole("button", { name: "Resource access", exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Change JAZU password", exact: true })).toBeVisible()
})
test("enrollment clears its URL token and requires matching passwords", async ({ page }) => {
    const api = await setup(page, false),
        token = "t".repeat(43)
    await page.goto(`/desk#jazu-invite=${token}`)
    const dialog = page.getByRole("dialog", { name: "Activate JAZU account", exact: true })
    await expect(dialog).toBeVisible()
    expect(new URL(page.url()).hash).toBe("")
    await dialog
        .getByLabel("New password (at least 15 characters)", { exact: true })
        .fill("a private enrollment password")
    await dialog.getByLabel("Repeat password", { exact: true }).fill("a different enrollment password")
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog.getByRole("status")).toHaveText("Passwords do not match.")
    expect(api.calls).toHaveLength(0)
    await dialog.getByLabel("Repeat password", { exact: true }).fill("a private enrollment password")
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(api.calls[0].body.token).toBe(token)
})
test("enrollment stays open when an existing account finishes loading", async ({ page }) => {
    let ready!: () => void
    const sessionReady = new Promise<void>((resolve) => {
        ready = resolve
    })
    await setup(page, true, sessionReady)
    await page.goto(`/desk#jazu-invite=${"t".repeat(43)}`)
    ready()
    await expect(page.locator("[data-account-name]").first()).toHaveText("eva@jasouza.com")
    await expect(page.getByRole("dialog", { name: "Activate JAZU account", exact: true })).toBeVisible()
    expect(new URL(page.url()).hash).toBe("")
})

test("project-only membership mounts writable files without exposing the node or Sessions", async ({ page }) => {
    const api = await setup(page),
        files: any[] = [],
        sockets: string[] = []
    api.resources.push({
        key: "project:pc:calc",
        node: "pc",
        project: "calc",
        rights: { read: true, write: true, execute: false },
        manage: false,
        actions: []
    })
    await page.routeWebSocket("**/api/_/server/ws*", (socket) => {
        sockets.push(socket.url())
        socket.close()
    })
    await page.route("**/api/_/resources/projects/pc/calc/fs", (route) => {
        const request = route.request().postDataJSON()
        files.push(request)
        if (request.op === "list")
            return route.fulfill({
                json: { result: { op: "list", entries: [{ name: "readme.txt", kind: "file", size: 12, mtime: 0 }] } }
            })
        if (request.op === "stat" && !["/", "/readme.txt"].includes(request.path))
            return route.fulfill({ status: 404, json: { error: { code: "ENOENT", message: "Not found" } } })
        if (request.op === "stat")
            return route.fulfill({
                json: {
                    result: {
                        op: "stat",
                        stat: {
                            kind: request.path === "/" ? "dir" : "file",
                            size: 12,
                            mtime: 0,
                            mode: 0,
                            writable: true
                        }
                    }
                }
            })
        return route.fulfill({
            json: { result: { op: "read", data: Buffer.from("Shared bytes").toString("base64"), size: 12, eof: true } }
        })
    })
    await page.goto("/server")
    await page.locator("#head_menu > summary").click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    const compute = page.locator('[data-compute-id="project-pc-calc"]')
    await expect(compute).toHaveCount(1)
    await compute.locator("summary").first().click()
    await expect(page.locator(".desk")).toHaveAttribute("data-compute", "project-pc-calc")
    await page.locator('.desk_side_tabs_drop[data-path="file:///"] > summary').click()
    await expect(page.getByText("readme.txt", { exact: true }).first()).toBeVisible()
    await expect(page.locator('[data-compute-id="server-pc"]')).toHaveCount(0)
    await expect(page.locator('.desk_side_tabs_drop[data-path="server:sessions"]')).toBeHidden()
    expect(sockets).toHaveLength(0)
    expect(files.some((request) => request.op === "list")).toBe(true)
    await expect(page.locator('[data-options-for="file:///"] [data-act="new_file"]').first()).toBeEnabled()
})
test("resource owners edit individual rights and save with the current policy revision", async ({ page }) => {
    const api = await setup(page),
        saved: any[] = []
    api.resources.push({
        key: "node:pc",
        node: "pc",
        rights: { read: true, write: true, execute: true },
        manage: true,
        policy: { owners: ["eva@jasouza.com"], members: { "john@ppl.jasouza.com": "r" } },
        revision: 3,
        base_revision: "base"
    })
    await page.route("**/api/_/resources/nodes/pc/access", async (route) => {
        saved.push(route.request().postDataJSON())
        expect(route.request().headers()["x-jazu-csrf"]).toBe("csrf")
        return route.fulfill({ json: { saved: true, revision: 4 } })
    })
    await page.goto("/desk")
    await page.locator("#head_account > summary").click()
    await page.getByRole("button", { name: "Resource access", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Resource access", exact: true }),
        node = dialog.getByRole("group", { name: "pc", exact: true })
    await expect(node.getByLabel("Member account or subject", { exact: true })).toHaveValue("john@ppl.jasouza.com")
    await node.getByLabel("Write", { exact: true }).check()
    await node.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog.getByRole("status")).toHaveText("Membership saved.")
    expect(saved[0]).toEqual({
        revision: 3,
        base_revision: "base",
        policy: { owners: ["eva@jasouza.com"], members: { "john@ppl.jasouza.com": "rw" } }
    })
    await expect(dialog.getByRole("button", { name: "Add member", exact: true })).toBeVisible()
})
