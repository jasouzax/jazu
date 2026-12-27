import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, copyFileSync } from "node:fs"
import { join, resolve } from "node:path"


function ensure_dir(dir: string): void {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

const DTS_CONTENT = `declare function createProgram(options?: any): Promise<any>;
export default createProgram;
`

export function build_packages(options: { check_only?: boolean, root?: string } = {}): void {
    const root = resolve(options.root ?? "."), build_dir = join(root, "build")
    if (!options.check_only) ensure_dir(build_dir)
    let missing_count = 0

    // 1. Check Busybox
    const bb_dir = join(build_dir, "busybox")
    if (!options.check_only) ensure_dir(bb_dir)
    for (const f of ["busybox.wasm", "busybox.js", "busybox.d.ts", "commands.json", "LICENSE"]) {
        if (!existsSync(join(bb_dir, f))) {
            console.warn(`[pkgbuild] Warning: missing busybox artifact: ${f}`)
            missing_count++
        }
    }

    // 2. Process Custom packages
    const program_dir = join(root, "desk/program")
    const names = existsSync(program_dir) ? readdirSync(program_dir).filter(name => name !== "busybox" && existsSync(join(program_dir, name, "program.json"))) : []
    for (const name of names) {
        const manifest = JSON.parse(readFileSync(join(program_dir, name, "program.json"), "utf8"))
        if (manifest.name !== name) throw new Error(`Program manifest name differs from its directory: ${name}`)
        const pkg_dir = join(build_dir, name)
        if (!options.check_only) ensure_dir(pkg_dir)
        const custom_dir = join(root, "desk/program", name)
        if (manifest.runtime) {
            if (manifest.sha256 !== undefined || manifest.files?.wasm !== undefined || manifest.files?.loader !== undefined) throw new Error(`Runtime adapter ${name} declares unused compiled artifacts`)
            for (const file of [join(root, manifest.runtime), join(pkg_dir, `${name}-LICENSE`), join(pkg_dir, `${name}-source.${manifest.extension}`)]) {
                if (!existsSync(file)) { console.warn(`[pkgbuild] Warning: missing adapter input: ${file}`); missing_count++ }
            }
            continue
        }

        // Ensure .d.ts exists
        const dts_file = join(pkg_dir, `${name}.d.ts`)
        if (!options.check_only && !existsSync(dts_file)) {
            writeFileSync(dts_file, DTS_CONTENT)
        }

        // Ensure LICENSE exists in pkg_dir
        const lic_file = join(pkg_dir, `${name}-LICENSE`)
        if (!options.check_only && !existsSync(lic_file) && existsSync(join(custom_dir, "LICENSE"))) {
            copyFileSync(join(custom_dir, "LICENSE"), lic_file)
        }

        const wasm_file = join(pkg_dir, `${name}.wasm`)
        const js_file = join(pkg_dir, `${name}.js`)

        if (!existsSync(wasm_file) || !existsSync(js_file)) {
            console.warn(`[pkgbuild] Warning: missing compiled artifact for ${name}: ${!existsSync(wasm_file) ? `${name}.wasm` : `${name}.js`}`)
            missing_count++
        }
    }

    // 3. Check Clang
    const clang_dir = join(build_dir, "clang")
    if (!options.check_only) ensure_dir(clang_dir)
    if (!existsSync(join(clang_dir, "clang.webc"))) {
        console.warn(`[pkgbuild] Warning: missing clang.webc in ${clang_dir}`)
        missing_count++
    }

    // 4. Check Pyodide & Python assets
    const py_dir = join(build_dir, "python_suite")
    for (const f of ["pyodide.asm.wasm", "pyodide.asm.js", "python_stdlib.zip"]) {
        if (!existsSync(join(py_dir, f))) {
            console.warn(`[pkgbuild] Warning: missing python asset: ${f}`)
            missing_count++
        }
    }

    if (missing_count > 0) {
        throw new Error(`Program artifact check failed: ${missing_count} required artifact(s) missing; restore the pinned archive with build artifacts restore`)
    } else {
        console.log("[pkgbuild] All packages and artifacts verified successfully.")
    }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"))) {
    build_packages()
}

