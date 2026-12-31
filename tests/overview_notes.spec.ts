/** Production page/runtime and real window viewers, with controlled editor responses. Backend grant transactions have independent tests. */
import { test, expect, type Page } from "./desk_fixture.ts"
import { execFileSync } from "node:child_process"
import type { Content_Member } from "../shared/content/project_authors.ts"
import type { Content_Block } from "../shared/content/editor.ts"

const generated = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "tests/fixtures/overview_note.ts"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }))

async function fixture(page: Page, owner = true) {
    const { html, admin, owner_name } = generated
    let blocks: Content_Block[] = structuredClone(generated.blocks), members: Content_Member[] = structuredClone(generated.members)
    const writes: any[] = []
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.route(/\/notes\/overview-fixture\/?$/, route => route.fulfill({ contentType: "text/html", headers: { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" }, body: html }))
    await page.route("**/api/_/session*", route => route.fulfill({ json: { user: owner ? { email: admin, name: owner_name, role: "owner" } : null, csrf: "test", google_enabled: false } }))
    await page.route("**/api/_/editor*", route => {
        const input = route.request().postDataJSON()
        if (input.action === "edit") { blocks = input.blocks; writes.push(input) }
        if (input.action === "members") { members = input.members || members; writes.push(input) }
        return route.fulfill({ json: { data: input.action === "read" ? { editable: owner, revision: "r1", name: "Interactive note", kind: "note", visibility: "public", members, authors: members.map(member => member.name ? `${member.name} <${member.email}>` : member.email), blocks } : input.action === "drafts" ? { pending: 0, revision: "d1", projects: [], owner } : {} } })
    })
    await page.goto("/notes/overview-fixture/")
    await expect(page.locator(".desk_overview")).toBeVisible()
    await expect(page.locator(".desk_overview [data-overview-slot=source] .desk_wbox")).toBeVisible()
    return { admin, writes, overview: page.locator(".desk_overview") }
}

test("note chips manage author access and notes expose free-form root insertion", async ({ page }) => {
    const { overview, writes, admin } = await fixture(page)
    await expect(overview.locator(".desk_author_chip")).toHaveCount(2)
    await expect(overview.getByRole("button", { name: "Add author", exact: true })).toHaveCount(0)
    await page.locator(".site_foot .desk_overview_edit").click()
    const administrator = overview.locator(`.desk_author_chip[data-author="${admin}"]`)
    await expect(administrator.getByRole("button", { name: "Remove author" })).toHaveCount(0)
    await expect(administrator.locator(".desk_author_write")).toBeDisabled()
    const reader = overview.locator('.desk_author_chip[data-author="reader@external.com"]')
    await reader.locator(".desk_author_write").click()
    await expect(reader.locator(".desk_author_write")).toHaveAttribute("aria-pressed", "true")
    await reader.locator(".desk_author_address").click()
    await reader.getByRole("textbox", { name: "Author email" }).fill("renamed@external.com")
    await reader.getByRole("button", { name: "Save", exact: true }).click()
    await overview.getByRole("button", { name: "Add author", exact: true }).click()
    const fresh = overview.locator(".desk_author_chip").last()
    await fresh.getByRole("textbox", { name: "Author email" }).fill("new@external.com")
    await fresh.getByRole("button", { name: "Save", exact: true }).click()
    await expect(overview.locator(".desk_overview_ghost").filter({ hasText: "+ Paragraph" })).toBeVisible()
    await expect(overview.locator(".desk_overview_ghost").filter({ hasText: "+ Abstract" })).toHaveCount(0)
    await expect(overview.locator(".desk_overview_ghost").filter({ hasText: "+ Introduction" })).toHaveCount(0)
    await page.locator(".site_foot .desk_overview_save").click()
    await expect.poll(() => writes.find(value => value.action === "members")?.members.map((member: Content_Member) => [member.email, member.write])).toEqual([[admin, true], ["renamed@external.com", true], ["new@external.com", false]])
    await expect(overview.getByRole("button", { name: "Add author", exact: true })).toHaveCount(0)
})

test("embedded headerless windows print current contents while standalone windows disappear", async ({ page }) => {
    const { overview } = await fixture(page)
    const source = overview.locator('[data-overview-slot="source"] .desk_wbox')
    await expect(source.locator(".desk_wbox_head")).toBeHidden()
    const field = source.locator("textarea.desk_wbox_body_text_input")
    await expect(field).toBeVisible(); await field.fill("print('LIVE UNSAVED')")
    const output = overview.locator('[data-overview-slot="output"] .desk_wbox')
    await expect(output).toContainText("Published output")
    await page.evaluate(() => dispatchEvent(new Event("beforeprint")))
    await page.emulateMedia({ media: "print" })
    const paper = page.locator(".research_print_live")
    await expect(paper).toBeVisible()
    await expect(paper.locator(".research_paper_code")).toContainText("LIVE UNSAVED")
    await expect(paper.locator("#research-print-output-figure .research_window_text")).toContainText("Published output")
    await expect(paper.locator("#research-print-live-figure .research_window_text")).toHaveText("")
    await expect(paper).not.toContainText("Standalone scratch")
    await expect(paper.locator(".desk_wbox")).toHaveCount(0)
    await expect(paper.locator(".research_paper_author").filter({ hasText: "Jane Reader" })).toContainText("reader@external.com")
    await page.emulateMedia({ media: "screen" })
    await expect(field).toHaveValue("print('LIVE UNSAVED')")
})

test("visitors can print current window edits without gaining author management", async ({ page }) => {
    const { overview } = await fixture(page, false)
    await expect(overview.getByRole("button", { name: "Add author", exact: true })).toHaveCount(0)
    await expect(overview.locator(".desk_author_write").first()).toBeDisabled()
    const source = overview.locator('[data-overview-slot="source"] textarea.desk_wbox_body_text_input')
    await source.fill("print('VISITOR DRAFT')")
    await page.evaluate(() => dispatchEvent(new Event("beforeprint")))
    await page.emulateMedia({ media: "print" })
    await expect(page.locator(".research_print_live .research_paper_code")).toContainText("VISITOR DRAFT")
})

test("a read split runs Python through the existing runtime and prints its current console", async ({ page }) => {
    test.setTimeout(180000)
    const { overview } = await fixture(page, false)
    await overview.locator('[data-overview-slot="source"] textarea.desk_wbox_body_text_input').fill("print('LIVE_PYTHON_OUTPUT')")
    const output = overview.locator('[data-overview-slot="live-output"] .desk_wbox')
    await output.getByRole("button", { name: "Start", exact: true }).click()
    await expect(output.locator('.desk_program_run[open]').getByRole("log")).toContainText("LIVE_PYTHON_OUTPUT", { timeout: 120000 })
    const runs = await output.locator(".desk_program_run").count()
    await page.evaluate(() => dispatchEvent(new Event("beforeprint")))
    await page.emulateMedia({ media: "print" })
    await expect(page.locator(".research_print_live .research_window_text").filter({ hasText: "LIVE_PYTHON_OUTPUT" })).toBeVisible()
    await page.emulateMedia({ media: "screen" })
    await expect(output.locator(".desk_program_run")).toHaveCount(runs)
})
