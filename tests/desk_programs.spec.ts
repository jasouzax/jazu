import { test, expect as base_expect, type Page } from "./desk_fixture.ts"
import { PDFDocument } from "pdf-lib"
const expect = base_expect.configure({ timeout: 30000 })

async function terminal(page: Page) {
    const open = page.locator(".desk_wbox").last().getByRole("button", { name: "Open terminal", exact: true })
    if (!await open.count()) await page.keyboard.press("Control+Enter")
    await open.click()
    const screen = page.locator(".xterm-rows")
    await expect(screen).toContainText("user@jasouza:")
    const send = async (command: string) => { await page.locator(".xterm-helper-textarea").pressSequentially(command); await page.keyboard.press("Enter") }
    const line = (value: string) => page.locator(".xterm-rows > div").filter({ hasText: new RegExp(`^${value}\\s*$`) }).last()
    return { screen, send, line }
}

test("local Git shell command creates a repository with readable commit history", async ({ page }) => {
    test.setTimeout(120000)
    await page.goto("/desk"); await page.locator("#head_new").click()
    const { send, line, screen } = await terminal(page)
    await send("mkdir git-fixture; cd git-fixture; git init; git config user.name Browser; git config user.email browser@example.invalid; echo hello > hello.txt; git add .; git commit -m BrowserCommit; echo GIT_COMMIT_$?; git log; echo GIT_LOG_$?; echo GIT_DONE")
    await expect(line("GIT_DONE")).toBeVisible({ timeout: 90000 })
    await expect(line("GIT_COMMIT_0")).toBeVisible(); await expect(line("GIT_LOG_0")).toBeVisible()
    await expect(screen).toContainText("BrowserCommit")
    expect(await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory(), repo = await root.getDirectoryHandle("git-fixture"), git = await repo.getDirectoryHandle(".git")
        return (await (await git.getFileHandle("HEAD")).getFile()).text()
    })).toContain("refs/heads/main")
})

test("upstream PDF and archive tools handle compressed files and report malformed input", async ({ page }) => {
    test.setTimeout(120000)
    const pdf = await PDFDocument.create()
    for (let index = 0; index < 3; index++) pdf.addPage().drawText(`Page ${index + 1}`)
    const bytes = [...await pdf.save()]
    await page.goto("/desk")
    await page.locator("#head_new").click()
    const { send, line, screen } = await terminal(page)
    await page.evaluate(async bytes => {
        const root = await navigator.storage.getDirectory()
        for (const [name, content] of [["structure.pdf", new Uint8Array(bytes)], ["malformed.pdf", "%PDF-1.4\n/Type /Pages /Count 99\n%%EOF"], ["payload.txt", "Archive browser payload\n"]] as const) {
            const writer = await (await root.getFileHandle(name, { create: true })).createWritable()
            await writer.write(content); await writer.close()
        }
    }, bytes)
    await send("qpdf --show-npages structure.pdf; echo PDF_PAGES_$?; qpdf --check malformed.pdf; echo PDF_INVALID_$?; 7z a payload.7z payload.txt; echo ARCHIVE_CREATE_$?; rm payload.txt; 7z x payload.7z; echo ARCHIVE_EXTRACT_$?; cat payload.txt; echo PORTS_DONE")
    await expect(line("PORTS_DONE")).toBeVisible()
    await expect(line("3")).toBeVisible()
    await expect(line("PDF_PAGES_0")).toBeVisible()
    await expect(line("PDF_INVALID_2")).toBeVisible()
    await expect(line("ARCHIVE_CREATE_0")).toBeVisible()
    await expect(line("ARCHIVE_EXTRACT_0")).toBeVisible()
    await expect(screen).toContainText("Archive browser payload")
    expect(await page.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle("payload.txt")).getFile()).text())).toBe("Archive browser payload\n")
})

test("shared Base64 aliases and JSON tools retain binary and structured files", async ({ page }) => {
    const binary = Uint8Array.from({ length: 65539 }, (_, index) => (index * 37) % 256)
    await page.goto("/desk")
    await page.locator("#head_new").click()
    const { send, line } = await terminal(page)
    await page.evaluate(async bytes => {
        const writer = await (await (await navigator.storage.getDirectory()).getFileHandle("source.bin", { create: true })).createWritable()
        await writer.write(new Uint8Array(bytes)); await writer.close()
    }, [...binary])
    await send("btoa < source.bin > encoded.txt; echo ENCODE_$?; atob < encoded.txt > decoded.bin; echo DECODE_$?; printf '{\"nested\":{\"value\":42}}' | json-flatten > flattened.json; echo JSON_$?; echo CODECS_DONE")
    await expect(line("CODECS_DONE")).toBeVisible()
    for (const name of ["ENCODE_0", "DECODE_0", "JSON_0"]) await expect(line(name)).toBeVisible()
    const output = await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory(), read = async (name: string) => (await root.getFileHandle(name)).getFile()
        return { encoded: await (await read("encoded.txt")).text(), decoded: [...new Uint8Array(await (await read("decoded.bin")).arrayBuffer())], json: JSON.parse(await (await read("flattened.json")).text()) }
    })
    expect(output.encoded.trim()).toBe(Buffer.from(binary).toString("base64"))
    expect(new Uint8Array(output.decoded)).toEqual(binary)
    expect(output.json).toEqual({ "nested.value": 42 })
})

test("terminal MIME lookup uses the registry projection in a browser worker", async ({ page }) => {
    await page.goto("/desk")
    await page.locator("#head_new").click()
    const { send, line } = await terminal(page)
    await send("mime-type wasm; mime-type .cjs; mime-type auto.js; mime-type woff2; mime-type no-such-extension; echo MIME_MISSING_$?; echo MIME_DONE")
    await expect(line("MIME_DONE")).toBeVisible()
    for (const value of ["application/wasm", "text/javascript", "application/auto-javascript", "font/woff2", "MIME_MISSING_1"]) await expect(line(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).toBeVisible()
})

test("project desks focus their project directory and share commands and the visitor home", async ({ page }) => {
    test.setTimeout(120000)
    await page.goto("/projects/galactic-strike")
    const directory = page.locator('.desk_side_item[data-path="/srv/projects/galactic-strike"]')
    await expect(page.locator("#head_menu")).toHaveAttribute("open", "")
    await expect(directory.locator(":scope > details")).toHaveAttribute("open", "")
    await expect(directory.locator(":scope > details > summary")).toHaveAttribute("data-focused", "")
    await expect(directory).toBeVisible()
    await expect(page.locator(".desk_wbox_head_path").first()).toHaveValue("file:///srv/projects/galactic-strike")
    await page.evaluate(async () => {
        const writer = await (await (await navigator.storage.getDirectory()).getFileHandle("project-home.txt", { create: true })).createWritable()
        await writer.write("visitor storage\n"); await writer.close()
    })
    await page.keyboard.press("Control+Enter")
    const window = page.locator(".desk_wbox").last()
    await window.getByRole("button", { name: "Open folder", exact: true }).click()
    await expect(window.locator(".desk_wbox_head_path")).toHaveValue("file:///srv/projects/galactic-strike")
    await page.keyboard.press("Control+Enter")
    const { screen, send, line } = await terminal(page)
    await expect(screen).toContainText("user@jasouza:/srv/projects/galactic-strike$")
    await send("pwd; ls; echo LIST_STATUS_$?; cat /home/user/project-home.txt; cd; pwd; echo PROJECT_HOME_OK")
    await expect(line("PROJECT_HOME_OK")).toBeVisible()
    await expect(line("/srv/projects/galactic-strike")).toBeVisible()
    await expect(line("LIST_STATUS_0")).toBeVisible()
    await expect(screen).toContainText("visitor storage")
    await expect(line("/home/user")).toBeVisible()
    await expect(screen).not.toContainText("ls: not found")
    await send("echo written-from-project > /home/user/from-project.txt; echo HOME_WRITE_OK")
    await expect(line("HOME_WRITE_OK")).toBeVisible()
    expect(await page.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle("from-project.txt")).getFile()).text())).toBe("written-from-project\n")
    await page.evaluate(() => {
        const link = document.createElement("a")
        link.href = "/projects/hypro"; link.textContent = "Next project"; link.id = "next-project"
        document.body.append(link)
        link.click()
    })
    await expect(page.locator("#desk")).toHaveAttribute("data-cwd", "/srv/projects/hypro")
    await expect(page.locator('.desk_side_item[data-path="/srv/projects/hypro"] > details > summary')).toHaveAttribute("data-focused", "")
    await expect(page.locator(".desk_wbox_head_path").first()).toHaveValue("file:///srv/projects/hypro")
    await page.keyboard.press("Control+Enter")
    const next = await terminal(page)
    await expect(next.screen).toContainText("user@jasouza:/srv/projects/hypro$")
    await next.send("ls; echo NEXT_LIST_STATUS_$?; cat /home/user/from-project.txt")
    await expect(next.screen).toContainText("NEXT_LIST_STATUS_0")
    await expect(next.screen).toContainText("written-from-project")
})

test("real additional WASMs run against the shared browser kernel and filesystem", async ({ page }) => {
    test.setTimeout(180000)
    const failures: string[] = [], wasm: string[] = []
    let stage = "boot"
    page.on("pageerror", error => failures.push(`${stage}: ${error.stack || error.message}`))
    page.on("request", request => { if (request.url().endsWith(".wasm")) wasm.push(request.url()) })
    await page.goto("/desk")
    const registry = await (await page.request.get("/assets/wasm/manifest.json")).json()
    expect(registry.map((image: { id: string }) => image.id)).toEqual(expect.arrayContaining([
        "busybox", "fastfetch", "htop", "tcc", "jq", "bchunk", "caesar", "morse", "optipng", "cwebp", "dwebp", "potrace", "flac", "mkbitmap", "metaflac", "bin2iso", "tree", "pwgen", "lame", "urlencode", "htmlencode", "rot13", "atob", "sha384sum", "json_flatten", "csv_json", "json2yaml", "ini_env_json", "lua", "quickjs", "scheme", "sqlite3", "image_tools"
    ]))
    expect(registry.find((image: { id: string }) => image.id === "atob").commands).toEqual(["atob", "btoa"])
    expect(registry.some((image: { id: string }) => image.id === "btoa")).toBe(false)
    expect(new Set(registry.map((image: { worker: string }) => image.worker)).size).toBe(1)
    for (const image of registry) expect((await page.request.get(image.worker)).headers()["cross-origin-embedder-policy"]).toBe("require-corp")
    expect(wasm).toHaveLength(0)
    const { screen, send, line } = await terminal(page)
    stage = "identity"
    await send("whoami; id; echo IDENTITY_OK")
    await expect(line("IDENTITY_OK")).toBeVisible()
    await expect(line("user")).toBeVisible()
    await expect(screen).toContainText("uid=1000(user)")
    stage = "fastfetch"
    await send("fastfetch --version; fastfetch --logo none --structure OS:Kernel:Uptime:CPU:Memory --pipe true; echo FASTFETCH_OK")
    await expect(line("FASTFETCH_OK")).toBeVisible({ timeout: 30000 })
    await expect(screen).toContainText("2.40.4")
    await expect(screen).toContainText("Jazu Browser Desktop")
    stage = "htop version"
    await send("htop --version; echo HTOP_VERSION_OK")
    await expect(line("HTOP_VERSION_OK")).toBeVisible()
    await expect(screen).toContainText("3.4.1")
    stage = "htop interactive"
    await send("htop")
    await expect(screen).toContainText("Tasks:", { timeout: 15000 })
    await expect(screen).toContainText("htop")
    await page.screenshot({ path: ".cache/desk-browser-results/htop-browser.png" })
    await page.locator(".xterm-helper-textarea").pressSequentially("q")
    await expect(screen).toContainText("user@jasouza:/home/user$")
    stage = "htop exit"
    await send("echo HTOP_EXIT_OK")
    await expect(line("HTOP_EXIT_OK")).toBeVisible()
    stage = "tcc"
    await send("printf '#include <stdio.h>\\nint hello(int x) { return x + 7; }\\n' > /home/user/hello.c; tcc -c /home/user/hello.c -o /home/user/hello.o; echo TCC_STATUS_$?")
    await expect(line("TCC_STATUS_0")).toBeVisible({ timeout: 30000 })
    expect(await page.evaluate(async () => [...new Uint8Array(await (await (await (await navigator.storage.getDirectory()).getFileHandle("hello.o")).getFile()).slice(0, 4).arrayBuffer())])).toEqual([0x7f, 69, 76, 70])
    expect(wasm.filter(url => /fastfetch-/.test(url))).toHaveLength(1)
    expect(wasm.filter(url => /htop-/.test(url))).toHaveLength(1)
    expect(wasm.filter(url => /tcc-/.test(url))).toHaveLength(1)
    expect(failures).toEqual([])
})

test("su changes real process credentials and only home file changes survive reload", async ({ page }) => {
    test.setTimeout(180000)
    await page.goto("/desk")
    await page.evaluate(async () => {
        const writer = await (await (await navigator.storage.getDirectory()).getFileHandle("hello.txt", { create: true })).createWritable()
        await writer.write("persistent before deletion"); await writer.close()
    })
    const { screen, send, line } = await terminal(page)
    await send("rm -rf /srv 2>/tmp/denied; test -d /srv && echo USER_DENIED")
    await expect(line("USER_DENIED")).toBeVisible()
    await send("su root -c 'whoami; id; rm -rf /srv; mkdir /root/session-only; echo transient > /etc/browser-session; rm /home/user/hello.txt; echo ROOT_MUTATION_OK'")
    await expect(line("ROOT_MUTATION_OK")).toBeVisible({ timeout: 20000 })
    await expect(line("root")).toBeVisible()
    await expect(screen).toContainText("uid=0(root)")
    await send("whoami; test ! -d /srv && test ! -f /home/user/hello.txt && echo BEFORE_REFRESH_OK")
    await expect(line("BEFORE_REFRESH_OK")).toBeVisible()
    await expect(line("user")).toBeVisible()
    await send('su root -c \'useradd -m guest; su guest -c "whoami; touch /home/guest/note"; echo GUEST_OK\'')
    await expect(line("GUEST_OK")).toBeVisible({ timeout: 15000 })
    await expect(line("guest")).toBeVisible()
    await page.reload()
    const after = await terminal(page)
    await after.send("test -d /srv && test ! -e /etc/browser-session && test ! -e /root/session-only && test ! -f /home/user/hello.txt && echo PERSISTENCE_OK")
    await expect(after.line("PERSISTENCE_OK")).toBeVisible()
    await after.send("whoami; id")
    await expect(after.line("user")).toBeVisible()
    await expect(after.screen).toContainText("uid=1000(user)")
})

test("additional language, database and image executables share persistent Desk files", async ({ page }) => {
    test.setTimeout(180000)
    const failures: string[] = []
    page.on("pageerror", error => failures.push(error.stack || error.message))
    await page.goto("/desk")
    await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory()
        for (const [name, content] of [
            ["pixels.ppm", new Uint8Array([...new TextEncoder().encode("P6\n2 1\n255\n"), 255, 0, 0, 0, 255, 0])],
            ["value.mjs", "export const n = 42;"],
            ["main.mjs", 'import {n} from "./value.mjs"; writeFile("result.txt", String(n)); print("JS_VALUE_" + n);'],
        ] as const) {
            const writer = await (await root.getFileHandle(name, { create: true })).createWritable()
            await writer.write(content); await writer.close()
        }
    })
    const { screen, send, line } = await terminal(page)
    await send('qjs main.mjs && lua -e \'local t={20,22}; print("LUA_VALUE_" .. (t[1]+t[2]))\' && scheme -e \'(display "SCHEME_VALUE_") (display (+ 20 22)) (newline)\' && sqlite3 sample.db "create table t(n); insert into t values(42);" && imgconvert --resize 4x2 --rotate 90 pixels.ppm output.png && imgconvert --crop 1x1+1+0 --grayscale pixels.ppm gray.png && echo EXTRA_TOOLS_OK')
    await expect(line("EXTRA_TOOLS_OK")).toBeVisible({ timeout: 60000 })
    await expect(screen).toContainText("JS_VALUE_42")
    await expect(screen).toContainText("LUA_VALUE_42")
    await expect(screen).toContainText("SCHEME_VALUE_42")
    expect(await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory()
        const bitmap = await createImageBitmap(await (await root.getFileHandle("output.png")).getFile())
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const context = canvas.getContext("2d")!
        context.drawImage(bitmap, 0, 0)
        const gray = await createImageBitmap(await (await root.getFileHandle("gray.png")).getFile())
        const result = { width: bitmap.width, height: bitmap.height, first: [...context.getImageData(0, 0, 1, 1).data], last: [...context.getImageData(1, 3, 1, 1).data], gray: [] as number[] }
        context.drawImage(gray, 0, 0)
        result.gray = [...context.getImageData(0, 0, 1, 1).data]
        gray.close()
        bitmap.close()
        return result
    })).toEqual({ width: 2, height: 4, first: [255, 0, 0, 255], last: [0, 255, 0, 255], gray: [149, 149, 149, 255] })
    await send("printf invalid | imgconvert --format png - broken.png; echo INVALID_IMAGE_STATUS_$?")
    await expect(line("INVALID_IMAGE_STATUS_1")).toBeVisible()
    await page.reload()
    const after = await terminal(page)
    await after.send('sqlite3 sample.db "select n from t;"; cat result.txt; echo; identify output.png; echo EXTRA_RELOAD_OK')
    await expect(after.line("EXTRA_RELOAD_OK")).toBeVisible({ timeout: 30000 })
    await expect(after.line("42")).toBeVisible()
    await expect(after.screen).toContainText("output.png: 2x4 4 channels")
    expect(failures).toEqual([])
})


test("upstream audio encoders produce files Chromium decodes with real samples", async ({ page }) => {
    test.setTimeout(120000)
    await page.goto("/desk")
    await page.locator("#head_new").click()
    const { send, line } = await terminal(page)
    await send("sox -n /home/user/codec.wav synth 0.137 sine 440; opusenc /home/user/codec.wav /home/user/codec.opus; echo OPUS_STATUS_$?; oggenc /home/user/codec.wav -o /home/user/codec.ogg; echo VORBIS_STATUS_$?")
    await expect(line("OPUS_STATUS_0")).toBeVisible()
    await expect(line("VORBIS_STATUS_0")).toBeVisible()
    const decoded = await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory(), audio = new AudioContext({ sampleRate: 48000 })
        try {
            const results = []
            for (const name of ["codec.opus", "codec.ogg"]) {
                const file = await (await root.getFileHandle(name)).getFile()
                const buffer = await audio.decodeAudioData(await file.arrayBuffer()), samples = buffer.getChannelData(0)
                let energy = 0, cosine = 0, sine = 0
                for (let i = 0; i < samples.length; i++) {
                    const phase = 2 * Math.PI * 440 * i / buffer.sampleRate
                    energy += samples[i] ** 2; cosine += samples[i] * Math.cos(phase); sine += samples[i] * Math.sin(phase)
                }
                results.push({ name, channels: buffer.numberOfChannels, duration: buffer.duration,
                    rms: Math.sqrt(energy / samples.length), amplitude: 2 * Math.hypot(cosine, sine) / samples.length })
            }
            return results
        } finally { await audio.close() }
    })
    for (const result of decoded) {
        expect(result.channels, result.name).toBe(1)
        expect(result.duration, result.name).toBeCloseTo(0.137, 2)
        expect(result.rms, result.name).toBeGreaterThan(0.05)
        expect(result.amplitude, result.name).toBeGreaterThan(result.rms * 1.2)
    }
})
