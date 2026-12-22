/* The desktop entry, sandboxed preloads, native host and the Host Computer's automation runtime are compiled into the site's cache.
   The automation entry is named by path only: src/gui never imports src/server. */
import { build } from "esbuild"
import { copyFileSync, mkdirSync, existsSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

export async function build_gui(root: string): Promise<string> {
    const directory = join(root, ".cache/gui"), source = fileURLToPath(new URL("../../", import.meta.url))
    mkdirSync(directory, { recursive: true })
    for (const [entry, name] of [["src/gui/main.ts", "main"], ["src/gui/host/preload.ts", "preload"], ["src/gui/browser/preload.ts", "browser"], ["shared/host/main.ts", "host"], ["src/server/browser/local.ts", "automation"]]) await build({ entryPoints: [join(source, entry)], outfile: join(directory, `${name}.cjs`), bundle: true, platform: "node", format: "cjs", target: "node22", external: ["electron"], logLevel: "error" })
    // Host Computer automation: the audio helper pages sit in assets/ next to the bundle
    mkdirSync(join(directory, "assets"), { recursive: true })
    for (const asset of ["audio_preload.js", "audio_capture.html"]) copyFileSync(join(source, "src/server/assets", asset), join(directory, "assets", asset))
    copyFileSync(join(source, "shared/host/pty_shim.py"), join(directory, "pty_shim.py"))
    copyFileSync(join(source, "src/gui/io/bridge.py"), join(directory, "bridge.py"))
    for (const asset of ["keyboard.html", "keyboard_preload.cjs"]) copyFileSync(join(source, "src/gui/input", asset), join(directory, asset))
    if(process.platform==="win32") {
        const helper=join(source,"shared/host/pty_win.exe"),destination=join(directory,"pty_win.exe")
        if(existsSync(helper))copyFileSync(helper,destination)
        else if(!existsSync(destination)||statSync(destination).mtimeMs<statSync(join(source,"shared/host/pty_win.c")).mtimeMs)(await import("../action/build/native.ts")).compile_windows_pty(source,destination)
    }
    return directory
}
