/** Run: npx playwright test -c tests/project_settings.config.ts */
import { test, expect, type Page } from "@playwright/test"

async function open(page: Page, lang = "en") {
    await page.goto("/")
    await page.waitForFunction("typeof window.open_form === 'function'")
    await page.evaluate(value => (window as any).open_form(value), lang)
}
const events = (page: Page) => page.evaluate(() => (window as any).events as string[])

test("saves metadata while preserving authors managed by Overview", async ({ page }) => {
    await page.goto("/")
    await page.waitForFunction("typeof window.open_form === 'function'")
    await page.evaluate(async () => {
        const command = async (input: unknown) => (await (await fetch("/editor", { method: "POST", body: JSON.stringify(input) })).json()).data
        const request = { target: "project", project: "demo", path: "/projects/demo", lang: "en" }, current = await command({ ...request, action: "settings" })
        await command({ ...request, action: "edit", revision: current.revision, settings: { ...current, collaborators: ["a@example.com", "b@example.com"], authors: ["Jane Doe <jane@external.com>", "John <john@external.com>"] } })
        await (window as any).open_form("en")
    })
    await page.getByLabel("Project name").fill("Renamed")
    await page.getByLabel("Visibility").selectOption("private")
    await expect(page.getByText("Manage authors and their access in Overview edit mode.")).toBeVisible()
    await expect(page.getByLabel("Authors (shown publicly)")).toHaveCount(0)
    await page.getByRole("button", { name: "Save" }).click()
    await expect.poll(() => events(page)).toContain("saved:private")
    await page.evaluate(() => (window as any).open_form("en"))
    await expect(page.getByLabel("Project name")).toHaveValue("Renamed")
    const current = await page.evaluate(async () => (await (await fetch("/editor", { method: "POST", body: JSON.stringify({ action: "settings", target: "project", project: "demo", path: "/projects/demo", lang: "en" }) })).json()).data)
    expect(current.collaborators).toEqual(["a@example.com", "b@example.com"])
    expect(current.authors).toEqual(["Jane Doe <jane@external.com>", "John <john@external.com>"])
})

test("title visibility toggles the draft and preserves pending outline edits and metadata", async ({ page }) => {
    await page.goto("/")
    await page.waitForFunction("typeof window.open_visibility === 'function'")
    await page.evaluate(() => (window as any).open_visibility())
    const toggle = page.getByRole("button", { name: "Visibility: Public", exact: true })
    await page.evaluate(() => (window as any).outline_ready = false)
    await toggle.click()
    await expect(page.getByRole("status")).toContainText("Save your outline")
    await expect(toggle).toHaveAttribute("aria-pressed", "false")
    await page.evaluate(() => (window as any).outline_ready = true)
    await toggle.click()
    const private_toggle = page.getByRole("button", { name: "Visibility: Private", exact: true })
    await expect(private_toggle).toHaveAttribute("aria-pressed", "true")
    await expect.poll(() => events(page)).toContain("visibility-saved")
    await private_toggle.click()
    await expect(toggle).toHaveAttribute("aria-pressed", "false")
    await page.evaluate(() => (window as any).open_form("en"))
    await expect(page.locator("form").getByLabel("Visibility")).toHaveValue("public")
    await expect(page.getByLabel("Project name")).toHaveValue("Demo")
})

test("keeps the form and explains a rejected save", async ({ page }) => {
    await open(page)
    await page.route("**/editor", route => route.request().postDataJSON().action === "edit" ? route.fulfill({ status: 409, json: { error: "This project changed; reload it before saving" } }) : route.continue())
    await page.getByLabel("Project name").fill("Unsaved name")
    await page.getByRole("button", { name: "Save" }).click()
    await expect(page.getByRole("status")).toContainText("changed")
    await expect(page.getByLabel("Project name")).toHaveValue("Unsaved name")
    expect(await events(page)).not.toContain("saved:public")
})

test("a rejected visibility save retains the displayed choice for retry after another editor's change", async ({ page }) => {
    await open(page)
    await page.evaluate(() => (window as any).open_visibility())
    await page.locator("form").getByLabel("Visibility").selectOption("private")
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(page.locator("form")).toHaveCount(0)
    let reject = true
    await page.route("**/editor", async route => {
        if (reject && route.request().postDataJSON().action === "edit") {
            reject = false
            await route.fulfill({ status: 409, json: { error: "This project changed; reload it before saving" } })
        } else await route.continue()
    })
    const toggle = page.getByRole("button", { name: "Visibility: Public", exact: true })
    await toggle.click()
    await expect(page.getByRole("status")).toContainText("changed")
    await expect(toggle).toBeEnabled()
    await toggle.click()
    await expect(page.getByRole("button", { name: "Visibility: Private", exact: true })).toHaveAttribute("aria-pressed", "true")
})

test("deletes only after confirmation", async ({ page }) => {
    await open(page)
    page.once("dialog", dialog => void dialog.dismiss())
    await page.getByRole("button", { name: "Delete project" }).click()
    await expect(page.getByRole("heading", { name: "Project settings" })).toBeVisible()
    page.once("dialog", dialog => void dialog.accept())
    await page.getByRole("button", { name: "Delete project" }).click()
    await expect.poll(() => events(page)).toContain("removed")
})

test("is labelled in Japanese", async ({ page }) => {
    await page.goto("/")
    await page.waitForFunction("typeof window.open_form === 'function'")
    await page.evaluate(() => (window as any).open_form("en"))
    await page.evaluate(() => { document.body.replaceChildren(); return (window as any).open_form("ja") })
    await expect(page.getByLabel("プロジェクト名")).toHaveValue("Demo")
    await expect(page.getByRole("button", { name: "プロジェクトを削除" })).toBeVisible()
})

test("lists private projects so their settings stay reachable", async ({ page }) => {
    await open(page)
    await page.evaluate(() => { document.body.replaceChildren(); return (window as any).open_private() })
    await expect(page.getByText("No private projects yet.")).toBeVisible()
    await open(page)
    await page.getByLabel("Visibility").selectOption("private")
    await page.getByRole("button", { name: "Save" }).click()
    await expect.poll(() => events(page)).toContain("saved:private")
    await page.evaluate(() => (window as any).open_private())
    await page.getByRole("button", { name: "Demo (demo)" }).click()
    expect(await events(page)).toContain("chose:demo")
})
