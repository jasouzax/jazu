/** Run: npx playwright test -c tests/project_settings.config.ts */
import { test, expect, type Page } from "@playwright/test"

async function open(page: Page, lang = "en") {
    await page.goto("/")
    await page.waitForFunction("typeof window.open_form === 'function'")
    await page.evaluate(value => (window as any).open_form(value), lang)
}
const events = (page: Page) => page.evaluate(() => (window as any).events as string[])

test("saves settings and shows what was saved", async ({ page }) => {
    await open(page)
    await page.getByLabel("Project name").fill("Renamed")
    await page.getByLabel("Visibility").selectOption("private")
    await page.getByLabel("Collaborator emails").fill("A@Example.com, b@example.com")
    await page.getByLabel("Authors (shown publicly)").fill("Jane Doe <jane@external.com>\nJohn <john@external.com>")
    await page.getByRole("button", { name: "Save" }).click()
    await expect.poll(() => events(page)).toContain("saved:private")
    await page.evaluate(() => (window as any).open_form("en"))
    await expect(page.getByLabel("Project name")).toHaveValue("Renamed")
    await expect(page.getByLabel("Collaborator emails")).toHaveValue("a@example.com\nb@example.com")
    await expect(page.getByLabel("Authors (shown publicly)")).toHaveValue("Jane Doe <jane@external.com>\nJohn <john@external.com>")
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

test("keeps the form and explains a rejected value", async ({ page }) => {
    await open(page)
    await page.getByLabel("Collaborator emails").fill("nobody")
    await page.getByRole("button", { name: "Save" }).click()
    await expect(page.getByRole("status")).toContainText("email")
    await expect(page.getByLabel("Collaborator emails")).toHaveValue("nobody")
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
