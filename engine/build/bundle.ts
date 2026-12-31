/* Bundle browser runtime and verified WASM inputs into hashed output assets. */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs"
import { join, dirname, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { build as esbuild_build } from "esbuild"
import type { page } from "../load/model.ts"
import type { output_files } from "../style/theme.ts"
import { sha256 } from "../../shared/util.ts"
import { command_owners } from "../../shared/desk/programs.ts"
import { source_root } from "./source.ts"
const runtime_entries: Record<string, string> = {
    "boot": "desk/site/boot.ts",
    "connect_folder": "desk/fs/personal.ts",
    "desk": "desk/index.ts",
    "desk_compare": "desk/plugin/compare.ts",
    "desk_files_util": "desk/window/folder/files.ts",
    "desk_flow": "desk/plugin/flow.ts",
    "desk_flow_rules": "desk/plugin/rules.ts",
    "desk_folder": "desk/window/folder.ts",
    "desk_folder_context": "desk/window/folder/context.ts",
    "desk_folder_cover": "desk/window/folder/cover.ts",
    "desk_folder_drag": "desk/window/folder/drag.ts",
    "desk_folder_drop": "desk/window/folder/drop.ts",
    "desk_fs": "desk/fs/opfs.ts",
    "desk_fs_permissions": "desk/fs/permissions.ts",
    "desk_host": "desk/host/host.ts",
    "desk_markdown": "desk/window/note.ts",
    "desk_media": "desk/window/media.ts",
    "desk_messages": "desk/window/messages.ts",
    "desk_mime": "desk/mime/detect.ts",
    "desk_navigation": "desk/action/history.ts",
    "desk_paths": "desk/fs/paths.ts",
    "desk_pdf": "desk/window/media/pdf.ts",
    "desk_plugins": "desk/plugin/loader.ts",
    "desk_preview": "desk/window/preview.ts",
    "desk_previews": "desk/window/previews.ts",
    "desk_proc": "desk/host/proc.ts",
    "desk_selection": "desk/window/folder/selection.ts",
    "desk_server": "desk/server/desk.ts",
    "desk_server_owner": "desk/server/owner.ts",
    "desk_shell": "desk/window/shell.ts",
    "program_frame": "desk/window/development/frame.ts",
    "desk_syntax": "desk/window/text/syntax.ts",
    "desk_users": "desk/work/users.ts",
    "desk_vfs": "desk/fs/vfs.ts",
    "desk_view": "desk/window/index.ts",
    "desk_window_controls": "desk/action/controls.ts",
    "expertise": "desk/site/expertise.ts",
    "home_directory": "desk/fs/home.ts",
    "kernel": "desk/kernel/process.ts",
    "llvm_service": "desk/program/gcc/service.ts",
    "loading": "desk/site/loading.ts",
    "memory_fs": "desk/fs/memory.ts",
    "menus": "desk/site/menus.ts",
    "notifications": "desk/site/notifications.ts",
    "page": "desk/site/page.ts",
    "pager": "desk/site/pager.ts",
    "print": "desk/site/print.ts",
    "proc_types": "desk/kernel/types.ts",
    "pwa": "desk/site/pwa.ts",
    "realtime": "desk/work/realtime.ts",
    "realtime_time": "desk/work/time.ts",
    "rireki_editor": "desk/site/rireki_editor.ts",
    "scroll": "desk/site/scroll.ts",
    "search": "desk/site/search.ts",
    "server_audio": "desk/server/audio.ts",
    "server_fs": "desk/server/fs.ts",
    "server_input": "desk/server/input.ts",
    "server_link": "desk/server/link.ts",
    "server_pty": "desk/server/pty.ts",
    "server_script": "desk/server/script.ts",
    "server_script_model": "desk/server/script_model.ts",
    "server_sessions": "desk/server/sessions.ts",
    "server_sessions_model": "desk/server/sessions_model.ts",
    "server_site": "desk/server/site.ts",
    "server_terminal": "desk/server/terminal.ts",
    "server_text": "desk/server/text.ts",
    "server_touch": "desk/server/touch.ts",
    "server_windows": "desk/server/windows.ts",
    "sign": "desk/work/sign.ts",
    "spa": "desk/site/spa.ts",
    "theme_switch": "desk/site/theme_switch.ts",
    "git_history": "desk/menu/version/local_history.ts",
    "wasm_host": "desk/kernel/wasm_host.ts",
    "wasm_procfs": "desk/kernel/procfs.ts",
    "wasm_protocol": "desk/kernel/wasm_protocol.ts",
    "wasm_worker": "desk/kernel/worker.ts",
    "wasm_worker_runtime": "desk/kernel/worker_runtime.ts",
    "work_drive": "desk/work/drive.ts",
    "work_session": "desk/work/session.ts"
}

async function bundle_script(root: string, entry: string, files: output_files, mode: string, format: "iife" | "esm" = "iife"): Promise<string> {
    const outdir = join(root, ".cache", "runtime")
    const entryNames = mode === "development" ? "assets/runtime/[name].dev" : "assets/runtime/[name].[hash]"
    const result = await esbuild_build({
        entryPoints: [{ in: join(root, runtime_entries[entry]), out: entry }], outdir, write: false, bundle: true, format,
        minify: mode === "production", entryNames, target: "es2020", logLevel: "silent",
        inject: entry === "git_history" ? [join(root, "desk/menu/version/buffer.ts")] : undefined,
        external: ["node:*", "ws", "@wasmer/sdk"],
    })
    const output = result.outputFiles[0]
    const rel = relative(outdir, output.path).replace(/\\/g, "/")
    files.set(rel, Buffer.from(output.contents))
    return "/" + rel
}

const static_bundle_cache = new Map<string, { fingerprint: string, assets: [string, string | Buffer][] }>()

function static_fingerprint(root: string, build_dir: string): string {
    const parts: string[] = []
    for (const file of [join(root, "package-lock.json"), join(build_dir, "busybox", "busybox.wasm"), join(build_dir, "busybox", "commands.json")]) {
        try { const s = statSync(file); parts.push(`${file}:${s.mtimeMs}:${s.size}`) } catch {}
    }
    const prog_dir = join(root, "desk", "program")
    if (existsSync(prog_dir)) {
        for (const entry of readdirSync(prog_dir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue
            const p = join(prog_dir, entry.name, "program.json")
            try { const s = statSync(p); parts.push(`${entry.name}:${s.mtimeMs}:${s.size}`) } catch {}
        }
    }
    return parts.join("|")
}

async function build_static_assets(root: string, build_dir: string, mode: string): Promise<[string, string | Buffer][]> {
    const fingerprint = static_fingerprint(root, build_dir)
    const cached = static_bundle_cache.get(mode)
    if (cached && cached.fingerprint === fingerprint) return cached.assets

    const static_files: output_files = new Map()
    const bb_dir = join(build_dir, "busybox")
    const ffmpeg_wrapper = dirname(fileURLToPath(import.meta.resolve("@ffmpeg/ffmpeg")))
    for (const name of readdirSync(ffmpeg_wrapper).filter(name => name.endsWith(".js"))) static_files.set(`assets/ffmpeg/wrapper/${name}`, readFileSync(join(ffmpeg_wrapper, name)))
    for (const name of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) static_files.set(name.endsWith(".wasm") ? `assets/wasm/${name}` : `assets/ffmpeg/core/${name}`, readFileSync(join(dirname(fileURLToPath(import.meta.resolve("@ffmpeg/core"))), name)))
    static_files.set("assets/ffmpeg/NOTICE.txt", Buffer.from("Genuine FFmpeg WebAssembly via @ffmpeg/core 0.12.10 (GPL-2.0-or-later). Source and build instructions: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v0.12.10 and https://github.com/ffmpegwasm/ffmpeg.wasm/tree/main/packages/core. Wrapper: @ffmpeg/ffmpeg (MIT). No emulated converters.\n"))
    static_files.set("assets/ffmpeg/COPYING.GPLv2", readFileSync(join(bb_dir, "LICENSE")))
    const worker = await bundle_script(root, "wasm_worker", static_files, mode)
    const wasm_bytes = readFileSync(join(bb_dir, "busybox.wasm"))
    const hash = sha256(wasm_bytes)
    const wasm_path = `assets/wasm/busybox-${hash.slice(0, 10)}.wasm`
    static_files.set(wasm_path, wasm_bytes)
    static_files.set("assets/wasm/busybox-LICENSE", readFileSync(join(bb_dir, "LICENSE")))
    static_files.set("assets/wasm/busybox.config", readFileSync(join(bb_dir, "busybox.config")))
    static_files.set("assets/terminal/xterm-5.5.0.css", readFileSync(fileURLToPath(import.meta.resolve("@xterm/xterm/css/xterm.css"))))
    const media_root = join(dirname(fileURLToPath(import.meta.resolve("mediabunny"))), "../../..")
    const media_version = JSON.parse(readFileSync(join(media_root, "package.json"), "utf8")).version as string
    static_files.set("assets/vendor/mediabunny-LICENSE.txt", readFileSync(join(media_root, "LICENSE")))
    static_files.set("assets/vendor/mediabunny-NOTICE.txt", `Mediabunny ${media_version}\nUnmodified library bundled for note video export.\nLicense: Mozilla Public License 2.0 (mediabunny-LICENSE.txt).\nSource package: https://registry.npmjs.org/mediabunny/-/mediabunny-${media_version}.tgz\n`)
    static_files.set("assets/vendor/uisfx-LICENSE.txt", readFileSync(join(dirname(fileURLToPath(import.meta.resolve("uisfx"))), "../LICENSE")))
    static_files.set("assets/wasm/busybox-source.tar.bz2", readFileSync(join(bb_dir, "busybox-source.tar.bz2")))
    for (const name of ["build.sh", "port.py", "host.c"]) {
        const p = join(root, "desk/program/busybox", name)
        if (existsSync(p)) static_files.set(`assets/wasm/busybox-port/${name}`, readFileSync(p))
    }
    const loader = async (name: string): Promise<string> => {
        const bundled = await esbuild_build({ entryPoints: [join(build_dir, name, `${name}.js`)], bundle: true, write: false, format: "esm", minify: mode === "production", target: "es2020", external: ["node:*", "ws", "@wasmer/sdk"], logLevel: "silent" })
        const bytes = bundled.outputFiles[0].contents
        const path = `assets/wasm/${name}-${sha256(bytes).slice(0, 10)}.mjs`
        static_files.set(path, Buffer.from(bytes))
        return "/" + path
    }
    const busybox_program = JSON.parse(readFileSync(join(root, "desk/program/busybox/program.json"), "utf8"))
    if (hash !== busybox_program.sha256) throw new Error("BusyBox integrity differs from its program manifest")
    const busybox_image = { id: "busybox", loader: await loader("busybox"), applet: true, version: busybox_program.version, worker, wasm: "/" + wasm_path, sha256: hash,
        commands: busybox_program.commands as string[], license: "/assets/wasm/busybox-LICENSE", source: "/assets/wasm/busybox-source.tar.bz2" }
    const programs = readdirSync(join(root, "desk/program"), { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name !== "busybox" && existsSync(join(root, "desk/program", entry.name, "program.json"))).map(entry => JSON.parse(readFileSync(join(root, "desk/program", entry.name, "program.json"), "utf8")))
    const program_images = await Promise.all(programs.map(async program => {
        const { name, version, extension, commands: cmd_list } = program
        const pkg_dir = join(build_dir, name)
        const lic_path = existsSync(join(pkg_dir, `${name}-LICENSE`)) ? join(pkg_dir, `${name}-LICENSE`) : join(pkg_dir, "LICENSE")
        static_files.set(`assets/wasm/${name}-LICENSE`, readFileSync(lic_path))
        static_files.set(`assets/wasm/${name}-source.${extension}`, readFileSync(join(pkg_dir, `${name}-source.${extension}`)))
        const port = join(pkg_dir, `${name}-port.tar.gz`)
        if (existsSync(port)) static_files.set(`assets/wasm/${name}-port.tar.gz`, readFileSync(port))
        const image = { id: name, version, worker, commands: cmd_list ?? [name], ...(program.replaces ? { replaces: program.replaces } : {}), license: `/assets/wasm/${name}-LICENSE`, source: `/assets/wasm/${name}-source.${extension}` }
        if (program.runtime) {
            if (program.sha256 !== undefined || program.files?.wasm !== undefined || program.files?.loader !== undefined) throw new Error(`Runtime adapter ${name} declares unused compiled artifacts`)
            const compiled = await esbuild_build({ entryPoints: [join(root, program.runtime)], bundle: true, write: false, format: "esm", minify: mode === "production", external: ["node:*", "ws", "@wasmer/sdk"], logLevel: "silent" })
            const path = `assets/wasm/${name}-runtime-${sha256(compiled.outputFiles[0].contents).slice(0, 10)}.mjs`
            static_files.set(path, Buffer.from(compiled.outputFiles[0].contents))
            return { ...image, runtime: "/" + path }
        }
        const bytes = readFileSync(join(pkg_dir, `${name}.wasm`)), prog_hash = sha256(bytes)
        if (prog_hash !== program.sha256) throw new Error(`Program integrity differs from desk/program/${name}/program.json`)
        const path = `assets/wasm/${name}-${prog_hash.slice(0, 10)}.wasm`
        static_files.set(path, bytes)
        return { ...image, loader: await loader(name), applet: false, wasm: "/" + path, sha256: prog_hash }
    }))
    const extra_assets: [string, string][] = [
        ["htop", "ncurses-source.tar.gz"],
        ["tcc", "tcc-sysroot.json"],
        ["tcc", "tcc-sysroot-LICENSE"],
        ["python_suite", "python_stdlib.zip"],
        ["python_suite", "pyodide.asm.js"],
        ["python_suite", "pyodide-lock.json"],
        ["python_suite", "pyodide.asm.wasm"],
        ["python_suite", "numpy-2.0.2-cp312-cp312-pyodide_2024_0_wasm32.whl"],
        ["clang", "clang.webc"],
    ]
    for (const [pkg, asset] of extra_assets) {
        const p = join(build_dir, pkg, asset)
        if (existsSync(p)) static_files.set(`assets/wasm/${asset}`, readFileSync(p))
    }
    const common_custom = join(root, "desk/program/common")
    for (const name of ["build.sh", "port.py", "compat.c", "package.ts"]) {
        const p = join(common_custom, name)
        if (existsSync(p)) static_files.set(`assets/wasm/programs-port/${name}`, readFileSync(p))
    }
    const wasmer_root = join(root, "node_modules", "@wasmer", "sdk")
    if (existsSync(wasmer_root)) {
        for (const dir of ["dist", "pkg"]) {
            const dir_path = join(wasmer_root, dir)
            if (existsSync(dir_path)) {
                for (const file of readdirSync(dir_path, { recursive: true })) {
                    const full = join(dir_path, String(file))
                    if (statSync(full).isFile()) {
                        const rel = relative(wasmer_root, full).replace(/\\/g, "/")
                        static_files.set(`assets/wasmer/${rel}`, readFileSync(full))
                    }
                }
            }
        }
    }
    command_owners([busybox_image, ...program_images], true)
    static_files.set("assets/wasm/manifest.json", JSON.stringify([busybox_image, ...program_images]))
    const tools_root = dirname(fileURLToPath(import.meta.resolve("pdf-lib/package.json")))
    const tools_version = JSON.parse(readFileSync(join(tools_root, "package.json"), "utf8")).version
    const tools_path = `assets/pdf-tools/${tools_version}/pdf-lib.mjs`
    static_files.set(tools_path, readFileSync(join(tools_root, "dist/pdf-lib.esm.min.js")))
    static_files.set(`assets/pdf-tools/${tools_version}/LICENSE`, readFileSync(join(tools_root, "LICENSE.md")))
    static_files.set("assets/pdf-tools.json", JSON.stringify({ module: "/" + tools_path }))
    const pdf_root = dirname(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")))
    const pdf_version = JSON.parse(readFileSync(join(pdf_root, "package.json"), "utf8")).version
    const pdf_base = `assets/pdfjs/${pdf_version}`
    for (const folder of ["build", "cmaps", "standard_fonts", "wasm"]) {
        for (const name of readdirSync(join(pdf_root, folder), { recursive: true })) {
            const path = join(pdf_root, folder, String(name))
            if (statSync(path).isFile() && !String(name).endsWith(".map") && (folder !== "build" || ["pdf.min.mjs", "pdf.worker.min.mjs"].includes(String(name)))) {
                static_files.set(`${pdf_base}/${folder}/${String(name).replace(/\\/g, "/")}`, readFileSync(path))
            }
        }
    }
    static_files.set(`${pdf_base}/LICENSE`, readFileSync(join(pdf_root, "LICENSE")))
    static_files.set("assets/pdfjs.json", JSON.stringify({ base: `/${pdf_base}/`, module: `/${pdf_base}/build/pdf.min.mjs`, worker: `/${pdf_base}/build/pdf.worker.min.mjs` }))

    const assets = [...static_files.entries()]
    static_bundle_cache.set(mode, { fingerprint, assets })
    return assets
}

export async function bundle_runtime(files: output_files, mode: string): Promise<{ page: string, theme_switch: string, desk_shell: string, boot: string }> {
    const root = source_root
    const build_dir = join(root, "build")
    const [static_assets, page, git_history, theme_switch, desk_shell, boot, program_frame] = await Promise.all([
        build_static_assets(root, build_dir, mode),
        bundle_script(root, "page", files, mode),
        bundle_script(root, "git_history", files, mode, "esm"),
        bundle_script(root, "theme_switch", files, mode),
        bundle_script(root, "desk_shell", files, mode),
        esbuild_build({ entryPoints: [join(root, "desk/site/boot.ts")], bundle: true, write: false, format: "iife", minify: true, logLevel: "silent" }),
        bundle_script(root, "program_frame", files, mode),
    ])
    for (const [k, v] of static_assets) files.set(k, v)
    files.set("assets/git-history.json", JSON.stringify({ module: git_history }))
    files.set("assets/program-frame.json", JSON.stringify({ script: program_frame }))
    return { page, theme_switch, desk_shell, boot: boot.outputFiles[0].text.trim() }
}
