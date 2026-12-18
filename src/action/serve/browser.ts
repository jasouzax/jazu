/* The emulated server's automation browser has its own profile and dies with its owning serve process. */
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { dirname, join, parse } from "node:path"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { build, transform } from "esbuild"
import { electron_command } from "../../cli/electron.ts"
import { stop_tree } from "../../cli/schedule/process.ts"
import { terminal_helper } from "./terminal.ts"

async function browser_entry(root: string): Promise<string> {
    const source = fileURLToPath(new URL("../../../", import.meta.url))
    const result = await build({
        stdin: { contents: 'import { launch_browser } from "./src/server/browser/main.ts"; launch_browser();', resolveDir: source, sourcefile: "local-browser.ts", loader: "ts" },
        bundle: true, write: false, platform: "node", format: "cjs", target: "node22",
        external: ["electron", "bufferutil", "utf-8-validate"], logLevel: "silent",
        banner: { js: 'process.send?.({ type: "browser-startup", phase: "loading runtime" });' },
        plugins: [{ name: "source-module-urls", setup(builder) {
            builder.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
                const contents = readFileSync(path, "utf8")
                if (!contents.includes("import.meta.url")) return undefined
                // Asset locations must stay relative to their source module,
                // rather than the generated entry in the site's cache.
                const output = await transform(contents, { loader: "ts", sourcefile: path, target: "node22", define: { "import.meta.url": JSON.stringify(pathToFileURL(path).href), __dirname: JSON.stringify(dirname(path)) } })
                return { contents: output.code, loader: "js" }
            })
        } }],
    })
    const bytes = result.outputFiles[0].contents
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16)
    const directory = join(root, ".cache/serve"), entry = join(directory, `browser.${hash}.cjs`)
    mkdirSync(directory, { recursive: true })
    if (!existsSync(entry) || !readFileSync(entry).equals(bytes)) writeFileSync(entry, bytes)
    return entry
}

export async function local_browser(root: string, origin: URL, secret: string): Promise<{ close(): Promise<void> }> {
    const executable = process.versions.electron ? process.execPath : createRequire(import.meta.url)("electron") as string
    const env: NodeJS.ProcessEnv = { ...process.env, JAZU_NODE_PROCESS: "1", JAZU_NODE_ROOT: root, JAZU_BROWSER_STATE: join(root, ".server/serve/browser"), SERVER_ROOT: parse(root).root, JAZU_ORIGIN: origin.origin, SERVER_AGENT_SECRET: secret, ...(process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY ? { JAZU_VIRTUAL_DISPLAY: "1" } : {}) }
    env.JAZU_LOCAL_HOST = "1"
    delete env.ELECTRON_RUN_AS_NODE; delete env.JAZU_PROCESS_WORKER; delete env.JAZU_GUI_PROCESS
    env.JAZU_PTY_HELPER = await terminal_helper(root)
    const command = electron_command(executable, [await browser_entry(root)], env)
    const child = spawn(command.executable, command.args, { cwd: root, env, windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "inherit", "inherit", "ipc"] })
    let exited = false
    const done = new Promise<void>(resolve => { child.once("exit", () => { exited = true; resolve() }); child.once("error", () => { exited = true; resolve() }) })
    const close = async () => {
        if (exited) return
        child.send({ type: "shutdown" }, () => {})
        const timer = setTimeout(() => { if (!exited && child.pid) void stop_tree(child.pid) }, 5000)
        try { await done } finally { clearTimeout(timer) }
    }
    let timer: ReturnType<typeof setTimeout> | undefined, phase = "starting Electron"
    try {
        await new Promise<void>((resolve, reject) => {
            child.once("error", () => reject(new Error("Cannot start the local automation browser")))
            child.once("exit", () => reject(new Error("Local automation browser exited before readiness")))
            child.on("message", (message: any) => {
                if (message?.type === "ready") resolve()
                else if (message?.type === "browser-startup" && ["loading runtime", "waiting for Electron", "initializing channels", "connecting to local Worker"].includes(message.phase)) phase = message.phase
            })
            // Runtime compilation finishes before spawning Electron, so this
            // deadline covers native initialization and the local connection.
            timer = setTimeout(() => reject(new Error(`Local automation browser did not become ready within 120 seconds (${phase})`)), 120000)
        })
        return { close }
    } catch (error) { await close(); throw error }
    finally { clearTimeout(timer) }
}
