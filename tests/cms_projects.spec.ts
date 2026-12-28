/** Browser project workflow uses the actual confined repository implementation behind an owner API fixture. */
import { test, expect } from "./desk_fixture.ts"
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, copyFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Project_Codebases } from "../src/server/editor/projects.ts"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { fileURLToPath } from "node:url"

for (const width of [1440, 390]) test(`private overlays and footer Publish at ${width}px`, async ({ page, browser }) => {
    const root = mkdtempSync(join(tmpdir(), "jazu-drafts-browser-")), visitor = await browser.newContext()
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: "reduce" })
    const guest = await visitor.newPage(), id = "private-draft-project", route_path = `/projects/${id}`
    mkdirSync(join(root, "content")); mkdirSync(join(root, "dist"))
    const config = JSON.parse(readFileSync("config.json", "utf8"))
    config.resources = {}; config.themes = ["default"]; config.default_theme = "default"
    writeFileSync(join(root, "config.json"), JSON.stringify(config))
    writeFileSync(join(root, "content/pages.xml"), '<theme name="default"/><page path="/" name="Home"/><page path="/projects" name="Projects"/>')
    writeFileSync(join(root, ".gitignore"), '.server/\n.cache/\ndist*/\n')
    copyFileSync("dist-review/index.json", join(root, "dist/index.json"))
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true }).trim()
    git("init", "-b", "feat/browser-drafts"); git("config", "user.name", "Browser"); git("config", "user.email", "browser@example.invalid"); git("add", "."); git("commit", "-m", "fixture")
    const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./cms_drafts_fixture.ts", import.meta.url)), root], { windowsHide: true, stdio: ["ignore", "ignore", "pipe", "ipc"] })
    let failure = ""; child.stderr!.on("data", bytes => { failure = (failure + bytes.toString()).slice(-8192) })
    const ready = await Promise.race([once(child, "message").then(([message]) => message as { port: number }), once(child, "exit").then(() => { throw new Error(failure || "Editor fixture exited") })])
    const origin = `http://127.0.0.1:${ready.port}`
    const state = () => fetch(origin + "/published").then(response => response.json()) as Promise<{ published?: any, builds: number }>
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message))
    let preview_failure = false
    await page.route("**/api/_/session*", route => route.fulfill({ json: { user: { email: "owner@example.invalid", name: "Owner", role: "owner" }, csrf: "test", google_enabled: false } }))
    await page.route("**/api/_/editor*", async route => {
        if (preview_failure && route.request().postDataJSON().action === "preview") { await route.fulfill({ status: 503, json: { error: { message: "Preview unavailable" } } }); return }
        const response = await fetch(origin, { method: "POST", body: route.request().postData() })
        await route.fulfill({ status: response.status, json: await response.json() })
    })
    const public_route = async (route: import("@playwright/test").Route) => {
        const { published } = await state()
        if (published) await route.fulfill({ json: published })
        else await route.fulfill({ status: 404, body: "Unpublished" })
    }
    await page.route(`**${route_path}/index.json*`, public_route)
    await guest.route(`**${route_path}/index.json*`, public_route)
    try {
        await guest.goto("/")
        await page.goto("/projects/")
        if (!await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
        await page.locator('[data-options-for="site:pages"]').getByRole("button", { name: "New page", exact: true }).click()
        const form = page.locator(".desk_site_editor[data-project-create]")
        await form.getByLabel("Project name", { exact: true }).fill("Private draft project")
        await page.locator(".site_foot_editor").getByRole("button", { name: "Save", exact: true }).click()
        await expect(page).toHaveURL(new RegExp(`${route_path}/?$`), { timeout: 30000 })
        await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", route_path)
        await expect(page.locator(".site_drafts .site_foot_badge")).toHaveText("1")
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
        expect(await page.locator(".site_foot").evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
        expect((await state()).builds).toBe(0); expect(git("rev-list", "--count", "HEAD")).toBe("1")
        expect(existsSync(join(root, `content/cms-project-${id}.xml`))).toBe(false)
        expect(await guest.evaluate(async path => (await fetch(path + "/index.json")).status, route_path)).toBe(404)
        await page.evaluate(() => document.dispatchEvent(new Event("jazu:signed-out")))
        await expect(page.locator(".site_drafts")).toHaveCount(0)
        await expect(page).toHaveURL(/\/projects$/)
        preview_failure = true
        await page.goto("/projects/")
        await expect(page.locator(".site_drafts [role=status]")).toHaveText("Preview unavailable")
        await page.evaluate(() => { (window as any).cms_draft_document = true })
        await page.waitForTimeout(500)
        expect(await page.evaluate(() => (window as any).cms_draft_document)).toBe(true)
        preview_failure = false
        // A full load starts with public HTML; authentication restores the private route from the node.
        await page.goto("/projects/")
        await expect(page.locator(".site_drafts .site_foot_badge")).toHaveText("1")
        const link = page.locator('.desk_side_page[data-path="site:pages"]').getByRole("link", { name: "Private draft project", exact: true })
        await expect(link).toHaveCount(1)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
        if (!await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
        await expect(link).toBeVisible()
        await link.click()
        await expect(page).toHaveURL(new RegExp(`${route_path}/?$`), { timeout: 30000 })
        await page.locator(".site_drafts").getByRole("button", { name: "Publish", exact: true }).click()
        await expect(page.locator(".site_drafts").getByRole("button", { name: "Publish", exact: true })).toBeDisabled()
        expect((await state()).builds).toBe(1); expect(git("rev-list", "--count", "HEAD")).toBe("2")
        expect(await guest.evaluate(async path => (await fetch(path + "/index.json")).status, route_path)).toBe(200)
        expect(errors).toEqual([])
    } finally { await page.close(); await visitor.close(); const stopped = once(child, "exit"); child.disconnect(); await stopped; rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
})

for (const width of [1440, 390]) test(`project creation and codebase workflow at ${width}px`, async ({ page }) => {
    test.setTimeout(180000)
    const root = mkdtempSync(join(tmpdir(), "jazu-cms-browser-")), codebases = new Project_Codebases(join(root, "projects"))
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message))
    let creation: any
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ colorScheme: width === 1440 ? "dark" : "light" })
    await page.route("**/api/_/session*", route => route.fulfill({ json: { user: { email: "owner@example.invalid", name: "Owner", role: "owner" }, csrf: "test", google_enabled: false } }))
    await page.route("**/api/_/editor*", async route => {
        const input = route.request().postDataJSON()
        try {
            let data: unknown
            if (input.target !== "project") throw new Error("Expected a project command")
            if (input.action === "create") {
                creation = input
                data = await codebases.create(input.project, input.name, input.info, { name: "Browser CMS", email: "browser@example.invalid" }, async () => ({ path: input.path }))
            } else if (input.action === "read") data = await codebases.read(input.project)
            else if (input.action === "files") data = await codebases.files(input.project, input.request)
            else if (input.action === "edit") data = await codebases.change(input.project, input.git, input.revision)
            await route.fulfill({ json: { data } })
        } catch (error) { await route.fulfill({ status: 409, json: { error: { code: (error as { code?: string }).code, message: error instanceof Error ? error.message : String(error) } } }) }
    })
    try {
        await page.goto("/projects/")
        const show_menu = async () => {
            if (!await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
            await expect.poll(() => page.locator(".desk_side").evaluate(node => Math.round(node.getBoundingClientRect().left))).toBeGreaterThanOrEqual(0)
        }
        await show_menu()
        await page.locator('[data-options-for="site:pages"]').getByRole("button", { name: "New page", exact: true }).click()
        const form = page.locator(".desk_site_editor[data-project-create]")
        await expect(form.getByRole("heading", { name: "Create project" })).toBeVisible()
        await expect(form.locator("fieldset")).toHaveCount(0)
        await expect(form.getByRole("button", { name: /hero|expertise/i })).toHaveCount(0)
        await form.getByLabel("Project name", { exact: true }).fill("Jazu CMS")
        await expect(form.getByLabel("Project ID", { exact: true })).toHaveValue("jazu-cms")
        // Reuse a published project route; publication itself is exercised through the real Worker integration test.
        await form.getByLabel("Project ID", { exact: true }).fill("jazu")
        await form.getByLabel("Description", { exact: true }).fill("A new codebase")
        expect(await form.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
        await page.screenshot({ path: `.cache/cms-project-create-${width}.png`, fullPage: true })
        await page.locator(".site_foot_editor").getByRole("button", { name: "Save", exact: true }).click()
        await expect(page).toHaveURL(/\/projects\/jazu$/)
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert", "")
        expect(creation.target).toBe("project"); expect(creation.blocks).toEqual([])
        await show_menu()
        await page.locator('[data-options-for="site:pages"]').getByRole("button", { name: "Open repository files" }).click()
        await show_menu()
        const files = page.locator('.desk_side_page[data-path="file:///"]')
        await expect(files.locator('.desk_side_item[data-path="/srv/projects/jazu/README.md"]')).toBeVisible()
        await files.locator('.desk_side_item[data-path="/srv/projects/jazu/README.md"] > details > summary').dblclick()
        if (width < 600 && await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
        const editor = page.locator("textarea.desk_wbox_body_text_input").first()
        await expect(editor).toBeVisible()
        await editor.fill("# Edited through Files\n")
        await page.locator('.desk_wbox:visible').first().locator(".desk_wbox_head_save").click()
        await expect.poll(() => readFileSync(join(codebases.directory("jazu"), "README.md"), "utf8")).toBe("# Edited through Files\n")
        await show_menu()
        await page.locator('[data-menu-kind="versions"]:not([hidden]) summary').first().click()
        const versions = page.locator(".desk_project_versions")
        await expect(versions).toBeVisible()
        await expect(versions.locator(".desk_project_changes")).toContainText("README.md")
        await versions.getByLabel("Commit message").fill("docs: edit in Files")
        await versions.getByRole("button", { name: "Commit all changes" }).click()
        await expect.poll(async () => (await codebases.read("jazu")).commits[0].subject).toBe("docs: edit in Files")
        await expect(versions.getByRole("button", { name: "Commit all changes" })).toBeDisabled()
        await versions.getByLabel("Branch or tag name").fill("feature/browser")
        await versions.getByRole("button", { name: "Apply", exact: true }).click()
        await expect(versions.getByRole("heading")).toContainText("feature/browser")
        await versions.getByLabel("Git operation").selectOption("checkout")
        await versions.getByLabel("Branch or tag name").fill("main")
        await versions.getByRole("button", { name: "Apply", exact: true }).click()
        await expect(versions.getByRole("heading")).toContainText("main")
        await page.locator('.desk_side_tabs_drop[data-path="site:pages"] > summary').click()
        await page.locator('[data-options-for="site:pages"]').getByRole("button", { name: "Run project" }).click()
        const terminal = page.locator(".xterm-helper-textarea").last(), screen = page.locator(".xterm-rows").last()
        await expect(screen).toContainText("$", { timeout: 60000 })
        await terminal.pressSequentially("pwd; echo linux-project > result.txt; cat result.txt")
        await terminal.press("Enter")
        await expect.poll(() => { try { return readFileSync(join(codebases.directory("jazu"), "result.txt"), "utf8") } catch { return "" } }).toBe("linux-project\n")
        await expect(screen).toContainText("/srv/projects/jazu")
        await codebases.files("jazu", { op: "write", path: "/test.py", offset: 0, truncate: true, data: Buffer.from("from pathlib import Path\nprint('PYTHON_PROJECT_OK')\nPath('python-result.txt').write_text(Path('README.md').read_text())\n").toString("base64") })
        await terminal.pressSequentially("python test.py"); await terminal.press("Enter")
        await expect(screen).toContainText("PYTHON_PROJECT_OK", { timeout: 60000 })
        await expect.poll(() => { try { return readFileSync(join(codebases.directory("jazu"), "python-result.txt"), "utf8") } catch { return "" } }, { timeout: 30000 }).toBe("# Edited through Files\n")
        expect(errors).toEqual([])
    } finally { await page.close(); rmSync(root, { recursive: true, force: true }) }
})

test("local projects use the active Host Computer and pass their native directory to Run", async ({ page }) => {
    const root = mkdtempSync(join(tmpdir(), "jazu-cms-host-")), codebases = new Project_Codebases(join(root, "projects"), true)
    await codebases.create("jazu", "Host project", "", { name: "Browser CMS", email: "browser@example.invalid" }, async () => ({}))
    const workspace = await codebases.read("jazu"), native = workspace.host_path!
    await page.addInitScript(({ native }) => {
        Object.defineProperty(navigator, "userAgent", { value: navigator.userAgent + " Electron/41.0.0" })
        ;(window as any).cms_host_calls = []
        const post = (message: object) => window.postMessage({ channel: "jazu-host", direction: "to_page", message }, location.origin)
        window.addEventListener("message", async event => {
            if (event.source !== window || event.data?.channel !== "jazu-host" || event.data.direction !== "to_host") return
            const message = event.data.message
            ;(window as any).cms_host_calls.push(message)
            if (message.type === "hello") post({ type: "host_ready", version: "1", user: "tester", hostname: "host", home: "/", shell: "cmd", pty: "conpty", sessions: [] })
            if (message.type !== "desktop") return
            let result: unknown = {}
            if (message.request.op === "info") result = { platform: "win32", root: "/", home: "/", layout: "computer", hostname: "host", shell: "cmd", user: "tester", audio: false, input: false, views: false, agent: false, drives: [{ name: native.split("/")[1], path: native.split("/")[1] + "\\" }] }
            if (message.request.op === "fs") result = await (await fetch("/__cms_host_fs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(message.request.request) })).json()
            if (message.request.op === "drives" || message.request.op === "windows") result = []
            const error = (result as { error?: object }).error
            post({ type: "desktop_result", id: message.id, ...(error ? { error } : { result }) })
        })
    }, { native })
    await page.route("**/api/_/session*", route => route.fulfill({ json: { user: { email: "owner@example.invalid", name: "Owner", role: "owner" }, csrf: "test", google_enabled: false } }))
    await page.route("**/api/_/editor*", async route => {
        const command = route.request().postDataJSON()
        await route.fulfill({ json: { data: command.action === "files" ? await codebases.files("jazu", command.request) : workspace } })
    })
    await page.route("**/__cms_host_fs", async route => {
        const request = route.request().postDataJSON(), path = request.path.replace(/\/$/, "") || "/"
        if (path === native || path.startsWith(native + "/")) {
            try { return await route.fulfill({ json: await codebases.files("jazu", { ...request, path: path.slice(native.length) || "/" }) }) }
            catch (error) { return route.fulfill({ json: { error: { code: (error as { code: string }).code, message: (error as Error).message } } }) }
        }
        const name = native.slice(path === "/" ? 1 : path.length + 1).split("/")[0]
        await route.fulfill({ json: request.op === "list" ? { op: "list", entries: name ? [{ name, kind: "dir", size: 0, mtime: 0 }] : [] } : { op: "stat", stat: { kind: "dir", size: 0, mtime: 0, mode: 0o755, writable: true } } })
    })
    try {
        await page.goto("/projects/jazu/")
        await expect.poll(() => page.evaluate(() => (window as any).jazu_computes_snapshot?.selected)).toBe("host-computer")
        for (const path of ["/privacy", "/projects/jazu"]) {
            await page.evaluate(path => { const a = document.createElement("a"); a.href = path; document.body.append(a); a.click(); a.remove() }, path)
            await expect(page.locator(".desk_site_map")).toHaveAttribute("data-site-path", path)
            await expect.poll(() => page.evaluate(() => (window as any).jazu_computes_snapshot?.selected)).toBe("host-computer")
            await expect(page.locator('[data-compute-id="host-computer"]')).toHaveCount(1)
        }
        if (!await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
        const controls = page.locator('[data-options-for="site:pages"]')
        if (!await page.locator('.desk_side_tabs_drop[data-path="site:pages"]').evaluate(node => (node as HTMLDetailsElement).open)) await page.locator('.desk_side_tabs_drop[data-path="site:pages"] > summary').click()
        await controls.getByRole("button", { name: "Open repository files" }).click()
        await expect(page.locator("#desk")).toHaveAttribute("data-compute", "host-computer")
        await expect(page.locator("#desk")).toHaveAttribute("data-cwd", native)
        await expect(page.locator(`.desk_side_item[data-path="${native}/README.md"]`)).toBeVisible()
        await page.locator('.desk_side_tabs_drop[data-path="site:pages"] > summary').click()
        await controls.getByRole("button", { name: "Run project" }).click()
        await expect.poll(() => page.evaluate(() => (window as any).cms_host_calls.find((request: any) => request.type === "open")?.cwd)).toBe(native)
        if (!await page.locator("#head_menu").evaluate(node => (node as HTMLDetailsElement).open)) await page.locator("#head_menu > summary").click()
        await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
        await page.locator('[data-compute-id="vfs"] > .desk_side_item_box > .desk_side_item_head').click()
        await expect(page.locator("#desk")).toHaveAttribute("data-compute", "vfs")
        const host_calls = await page.evaluate(() => (window as any).cms_host_calls.filter((request: any) => request.type === "open").length)
        await page.locator("#head_new").click()
        await page.locator(".desk_wbox_body_empty_terminal:visible").last().click()
        const screen = page.locator(".xterm-rows").last(), terminal = page.locator(".xterm-helper-textarea").last()
        await expect(screen).toContainText("$", { timeout: 60000 })
        await terminal.pressSequentially("pwd; cat README.md"); await terminal.press("Enter")
        await expect(screen).toContainText("/srv/projects/jazu")
        await expect(screen).toContainText("Host project")
        expect(await page.evaluate(() => (window as any).cms_host_calls.filter((request: any) => request.type === "open").length)).toBe(host_calls)
    } finally { await page.close(); rmSync(root, { recursive: true, force: true }) }
})
