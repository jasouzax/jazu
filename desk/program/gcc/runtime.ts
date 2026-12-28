import { worker_rpc, write_descriptor, write_output } from "../../kernel/rpc.ts"
import { io_chunk } from "../../kernel/wasm_protocol.ts"
import type { worker_start } from "../../kernel/wasm_protocol.ts"
import { compile_with_llvm } from "./service.ts"

export async function run_program(start: worker_start, send: (value: unknown) => void): Promise<void> {

    const rpc = worker_rpc(start.shared, send, code => { throw Object.assign(new Error(`errno: ${code}`), { errno: code }) })
    function call(op: string, args: unknown = {}): any {
        if (op === "exec" || op === "spawn") args = { ...(args as object), descriptors: start.descriptors, cwd: start.cwd }
        return rpc(op, args)
    }

    const stdout_desc = start.descriptors.find(d => d.fd === 1)
    const stderr_desc = start.descriptors.find(d => d.fd === 2)

    const write_stdout = (text: string) => write_output(call, send, stdout_desc, text)
    const write_stderr = (text: string) => write_output(call, send, stderr_desc, text)

    function norm_path(path: string): string {
        const parts: string[] = []
        for (const p of path.split("/")) {
            if (p === "..") parts.pop()
            else if (p && p !== ".") parts.push(p)
        }
        return "/" + parts.join("/")
    }

    function resolve_path(p: string): string {
        if (p.startsWith("/")) return norm_path(p)
        return norm_path((start.cwd.replace(/\/+$/, "") || "/") + "/" + p)
    }

    function read_vfs_bytes(path: string): Uint8Array {
        const info = call("stat", { path })
        if ((info.mode & 0o170000) !== 0o100000) throw new Error(`Not a regular file: ${path}`)
        const handle = call("open", { path, flags: 0 })
        try {
            const bytes = new Uint8Array(info.size)
            let offset = 0
            while (offset < bytes.length) {
                const chunk = call("read", { handle, length: Math.min(io_chunk, bytes.length - offset) })
                if (!chunk.length) throw new Error(`Unexpected end of file: ${path}`)
                bytes.set(chunk, offset)
                offset += chunk.length
            }
            return bytes
        } finally { call("close", { handle }) }
    }

    function write_vfs_bytes(path: string, bytes: Uint8Array): void {
        call("create", { path, mode: 0o100755 })
        const handle = call("open", { path, flags: 1 })
        try {
            write_descriptor(call, handle, bytes)
        } finally { call("close", { handle }) }
    }

    try {
        const prog = start.argv[0].split("/").pop() || "gcc"
        const args = start.argv.slice(1)
        const is_cxx = /g\+\+|c\+\+|clang\+\+/.test(prog)
        const is_cpp = prog === "cpp"

        let outfile: string | null = null
        let mode = is_cpp ? "preprocess" : "exe"
        let show_version = false
        let show_verbose = false
        let show_help = false
        let dump_version = false
        let dump_machine = false
        let print_dirs = false

        let is_x86_64 = false
        const x86_args: string[] = []
        const input_files: string[] = []
        const extra_flags: string[] = is_cpp ? ["-E"] : []
        const inc_paths: string[] = []

        for (let i = 0; i < args.length; i++) {
            const arg = args[i]
            if (arg === "-m64") {
                is_x86_64 = true
                continue
            }
            if ((arg === "-target" || arg === "--target") && i + 1 < args.length) {
                const targetVal = args[++i]
                if (targetVal.startsWith("x86_64")) {
                    is_x86_64 = true
                } else {
                    extra_flags.push(arg, targetVal)
                    x86_args.push(arg, targetVal)
                }
                continue
            }
            if (arg.startsWith("-target=") || arg.startsWith("--target=")) {
                if (arg.includes("x86_64")) {
                    is_x86_64 = true
                } else {
                    extra_flags.push(arg)
                    x86_args.push(arg)
                }
                continue
            }
            x86_args.push(arg)
            if (arg === "--version") {
                show_version = true
            } else if (arg === "-v") {
                show_verbose = true
            } else if (arg === "-h" || arg === "--help") {
                show_help = true
            } else if (arg === "-dumpversion") {
                dump_version = true
            } else if (arg === "-dumpmachine") {
                dump_machine = true
            } else if (arg === "-print-search-dirs") {
                print_dirs = true
            } else if (arg === "-o" && i + 1 < args.length) {
                outfile = args[++i]
                x86_args.push(outfile)
            } else if (arg.startsWith("-o") && arg.length > 2) {
                outfile = arg.slice(2)
            } else if (arg === "-c") {
                mode = "obj"
                extra_flags.push(arg)
            } else if (arg === "-S") {
                mode = "asm"
                extra_flags.push(arg)
            } else if (arg === "-E") {
                mode = "preprocess"
                extra_flags.push(arg)
            } else if (arg === "-I" && i + 1 < args.length) {
                const inc = args[++i]
                inc_paths.push(inc)
                extra_flags.push("-I" + resolve_path(inc))
                x86_args.push(inc)
            } else if (arg.startsWith("-I") && arg.length > 2) {
                inc_paths.push(arg.slice(2))
                extra_flags.push("-I" + resolve_path(arg.slice(2)))
            } else if ((arg === "-arch" || arg === "-x" || arg === "-sysroot" || arg === "--sysroot") && i + 1 < args.length) {
                const val = args[++i]
                extra_flags.push(arg, val)
                x86_args.push(val)
            } else if (arg.startsWith("-")) {
                extra_flags.push(arg)
            } else {
                input_files.push(arg)
            }
        }

        if (show_help) {
            write_stdout(`Usage: ${prog} [options] file...\nOptions:\n  --help                   Display this information.\n  --version                Display compiler version information.\n  -v                       Display the programs invoked by the compiler.\n  -E                       Preprocess only.\n  -c                       Compile and assemble, but do not link.\n  -o <file>                Place the output into <file>.\n  -I <dir>                 Add <dir> to search path for include files.\n  -O<n>                    Set optimization level to <n>.\n  -Wall                    Enable compiler warnings.\n`)
            send({ exit: 0 })
            return
        }

        if (show_version || dump_version || dump_machine || print_dirs || (show_verbose && input_files.length === 0)) {
            const flag = show_version ? "--version" : dump_version ? "-dumpversion" : dump_machine ? "-dumpmachine" : print_dirs ? "-print-search-dirs" : "--version"
            const result = await compile_with_llvm({ sources: [], args: [flag], outputName: "-" })
            if (result.stdout) write_stdout(result.stdout)
            if (result.stderr) write_stderr(result.stderr)
            send({ exit: result.exitCode })
            return
        }

        if (input_files.length === 0) {
            write_stderr(`${prog}: fatal error: no input files\ncompilation terminated.\n`)
            send({ exit: 1 })
            return
        }

        if (is_x86_64) {
            const env = Object.entries(start.env).map(([k, v]) => `${k}=${v}`)
            call("exec", { file: "/bin/x86_64-tcc", argv: ["x86_64-tcc", ...x86_args], env })
            return
        }

        if (show_verbose) extra_flags.push("-v")

        // Determine destination output file
        let target_out = outfile
        if (!target_out) {
            if (mode === "obj") {
                const base = input_files[0].split("/").pop() || "a"
                target_out = base.replace(/\.[^.]+$/, "") + ".o"
            } else if (mode === "asm") {
                const base = input_files[0].split("/").pop() || "a"
                target_out = base.replace(/\.[^.]+$/, "") + ".s"
            } else if (mode === "preprocess") {
                target_out = "-"
            } else {
                target_out = "a.out"
            }
        }

        // Read source files from Virtual File System
        const sources: { name: string, content: Uint8Array }[] = []
        for (const rel of input_files) {
            const abs = resolve_path(rel)
            const bytes = read_vfs_bytes(abs)
            sources.push({ name: abs, content: bytes })
        }

        // Preserve source-relative headers and nested explicit include directories.
        const includes: Record<string, Uint8Array> = {}
        const visited = new Set<string>()
        function include_tree(path: string): void {
            if (visited.has(path)) return
            visited.add(path)
            for (const name of call("list", { path }) as string[]) {
                const child = resolve_path(`${path}/${name}`)
                const info = call("stat", { path: child })
                if ((info.mode & 0o170000) === 0o040000) include_tree(child)
                else if (/\.(?:h|hh|hpp|hxx|inc|inl|tcc)$/i.test(name)) includes[child] = read_vfs_bytes(child)
            }
        }
        for (const dir of new Set([...inc_paths.map(resolve_path), ...sources.map(src => src.name.slice(0, src.name.lastIndexOf("/")) || "/")])) include_tree(dir)

        const out_basename = target_out.includes("/") ? target_out.split("/").pop()! : target_out

        // Compile with LLVM Clang toolchain
        const res = await compile_with_llvm({
            sources,
            includes,
            outputName: out_basename,
            args: extra_flags,
            isCxx: is_cxx
        })

        if (res.exitCode !== 0) {
            if (res.stderr) write_stderr(res.stderr)
            if (res.stdout) write_stdout(res.stdout)
            send({ exit: res.exitCode || 1 })
            return
        }

        if (target_out !== "-" && !extra_flags.includes("-fsyntax-only") && !res.outputBytes) throw new Error("Compiler did not produce its requested output")
        if (res.outputBytes) {
            const abs_out = resolve_path(target_out)
            write_vfs_bytes(abs_out, res.outputBytes)
        }

        if (res.stderr) write_stderr(res.stderr)
        if (res.stdout) write_stdout(res.stdout)
        send({ exit: 0 })
    } catch (error) {
        write_stderr(`fatal error: ${error instanceof Error ? error.message : String(error)}\n`)
        send({ exit: 1 })
    }
}
