import { worker_rpc, write_output } from "../../kernel/rpc.ts"
import type { worker_start } from "../../kernel/wasm_protocol.ts"
import { loadPyodide } from "pyodide"
import { runtime_root } from "../../site/root.ts"
import { absolute_path, mount_filesystem } from "./filesystem.ts"
import { io_chunk } from "../../kernel/wasm_protocol.ts"

let pyodideInstance: any = null

export async function run_program(start: worker_start, send: (value: unknown) => void): Promise<void> {
    const decoder = new TextDecoder()
    let cwd = start.cwd

    const rpc = worker_rpc(start.shared, send, code => {
        if (pyodideInstance?.FS) throw new pyodideInstance.FS.ErrnoError(code)
        throw Object.assign(new Error(`errno: ${code}`), { errno: code })
    })
    function call(op: string, args: Record<string, any> = {}): any {
        for (const key of ["path", "from", "to"]) if (typeof args[key] === "string") args[key] = absolute_path(cwd, args[key])
        const value = rpc(op, args)
        if (op === "chdir") cwd = args.path
        return value
    }

    const stdout_desc = start.descriptors.find(d => d.fd === 1)
    const stderr_desc = start.descriptors.find(d => d.fd === 2)
    const stdin_desc = start.descriptors.find(d => d.fd === 0)

    const write_stdout = (text: string) => write_output(call, send, stdout_desc, text)
    const write_stderr = (text: string) => write_output(call, send, stderr_desc, text)

    let stdin_buffer = ""
    let stdin_eof = false

    function read_stdin_chunk(): Uint8Array {
        if (!stdin_desc || stdin_eof) return new Uint8Array()
        try {
            const bytes: number[] = call("read", { handle: stdin_desc.handle, length: 1024 })
            if (bytes.length === 0) {
                stdin_eof = true
            }
            return new Uint8Array(bytes)
        } catch {
            stdin_eof = true
            return new Uint8Array()
        }
    }

    function read_line_stdin(): string {
        while (!stdin_buffer.includes("\n") && !stdin_eof) {
            const chunk = read_stdin_chunk()
            if (chunk.length === 0) break
            stdin_buffer += decoder.decode(chunk)
        }
        if (!stdin_buffer.includes("\n")) {
            const rem = stdin_buffer
            stdin_buffer = ""
            return rem
        }
        const idx = stdin_buffer.indexOf("\n")
        const line = stdin_buffer.slice(0, idx + 1)
        stdin_buffer = stdin_buffer.slice(idx + 1)
        return line
    }

    function read_all_stdin(): string {
        while (!stdin_eof) {
            const chunk = read_stdin_chunk()
            if (chunk.length === 0) break
            stdin_buffer += decoder.decode(chunk)
        }
        const res = stdin_buffer
        stdin_buffer = ""
        return res
    }

    function is_stdin_tty(): boolean {
        if (!stdin_desc) return false
        try {
            return Boolean(stdin_desc.tty || call("isatty", { handle: stdin_desc.handle }))
        } catch {
            return Boolean(stdin_desc.tty)
        }
    }

    function read_vfs_file(path: string): string | null {
        try {
            const info = call("stat", { path })
            if (!info || (info.mode & 0o170000) !== 0o100000) return null
            const handle = call("open", { path, flags: 0 })
            const bytes = new Uint8Array(info.size)
            try { let offset = 0; while (offset < bytes.length) { const chunk = call("read", { handle, length: Math.min(io_chunk, bytes.length - offset) }); if (!chunk.length) break; bytes.set(chunk, offset); offset += chunk.length }; return decoder.decode(bytes.subarray(0, offset)) }
            finally { call("close", { handle }) }
        } catch {
            return null
        }
    }

    let exit_code = 0

    try {
        const prog = start.argv[0].split("/").pop() || "python"
        const args = start.argv.slice(1)

        // Pyodide does not provide pip persistence or CPython virtual environments.
        // Reject these commands rather than claiming an installation or isolation.
        if (["pip", "pip3", "venv"].includes(prog)) {
            write_stderr(`${prog}: unsupported in this Pyodide runtime; no packages or environments were created.\n`)
            send({ exit: 1 })
            return
        }

        // Command: python / python3
        let code_arg: string | null = null
        let script_file: string | null = null
        let script_args: string[] = []
        let force_interactive = false
        let show_version = false

        for (let i = 0; i < args.length; i++) {
            const arg = args[i]
            if (arg === "-V" || arg === "--version") {
                show_version = true
                break
            }
            if (arg === "-h" || arg === "--help") {
                write_stdout("usage: python [option] ... [-c cmd | -m mod | file] [arg] ...\nOptions and arguments:\n-c cmd : program passed in as string\n-m mod : run library module as a script\n-V     : print the Python version number and exit\n-h     : print this help message and exit\n-i     : inspect interactively after running script\nfile   : program read from script file\n")
                send({ exit: 0 })
                return
            }
            if (arg === "-i") {
                force_interactive = true
                continue
            }
            if (arg === "-c" && i + 1 < args.length) {
                code_arg = args[i + 1]
                script_args = [start.argv[0], ...args.slice(i + 2)]
                break
            }
            if (arg === "-m" && i + 1 < args.length) {
                const mod = args[i + 1]
                if (mod === "pip" || mod === "venv") {
                    write_stderr(`python -m ${mod}: unsupported in this Pyodide runtime; no packages or environments were created.\n`)
                    send({ exit: 1 })
                    return
                }
                code_arg = `import runpy; runpy.run_module(${JSON.stringify(mod)}, run_name="__main__", alter_sys=True)`
                script_args = [mod, ...args.slice(i + 2)]
                break
            }
            if (!arg.startsWith("-")) {
                script_file = arg
                script_args = [arg, ...args.slice(i + 1)]
                break
            }
        }

        // Initialize Pyodide
        if (!pyodideInstance) {
            let indexURL = "https://cdn.jsdelivr.net/pyodide/v0.27.8/full/"
            if (typeof process !== "undefined" && process.versions?.node) {
                try {
                    const { resolve } = await import("node:path")
                    indexURL = resolve("node_modules/pyodide")
                } catch {}
            } else if (typeof location !== "undefined") {
                indexURL = new URL("assets/wasm/", runtime_root()).href
            }

            const opts = {
                indexURL,
                stdout: (text: string) => write_stdout(text + "\n"),
                stderr: (text: string) => write_stderr(text + "\n"),
                stdin: () => read_line_stdin(),
            }

            try {
                pyodideInstance = await loadPyodide(opts)
            } catch (err) {
                // If local assets fail to load in browser, fall back to upstream CDN
                if (typeof location !== "undefined" && indexURL !== "https://cdn.jsdelivr.net/pyodide/v0.27.8/full/") {
                    pyodideInstance = await loadPyodide({
                        ...opts,
                        indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.8/full/",
                    })
                } else {
                    throw err
                }
            }
        }
        const pyodide = pyodideInstance
        // Interactive prompts often have no newline. Batched callbacks hide them while input() waits.
        const stdout_decoder = new TextDecoder(), stderr_decoder = new TextDecoder()
        pyodide.setStdout({ write: (bytes: Uint8Array) => { write_stdout(stdout_decoder.decode(bytes, { stream: true })); return bytes.length }, isatty: is_stdin_tty() })
        pyodide.setStderr({ write: (bytes: Uint8Array) => { write_stderr(stderr_decoder.decode(bytes, { stream: true })); return bytes.length }, isatty: is_stdin_tty() })
        if (show_version) {
            write_stdout(`Python ${pyodide.runPython("import sys; sys.version.split()[0]")}\n`)
            send({ exit: 0 })
            return
        }
        mount_filesystem(pyodide.FS, call, start.cwd)

        // Set sys.argv
        const argv_json = JSON.stringify(script_args.length > 0 ? script_args : [start.argv[0]])
        await pyodide.runPythonAsync(`import sys, os; sys.argv = ${argv_json}; os.environ.update(${JSON.stringify(start.env)})`)

        // If -c was passed
        if (code_arg !== null) {
            await pyodide.loadPackagesFromImports(code_arg)
            send({ started: true })
            await pyodide.runPythonAsync(code_arg)
            if (!force_interactive) {
                send({ exit: 0 })
                return
            }
        }

        // If a script file was passed
        if (script_file !== null && script_file !== "-") {
            pyodide.globals.set("__file__", absolute_path(cwd, script_file))
            const script_content = read_vfs_file(script_file)
            if (script_content === null) {
                write_stderr(`python: can't open file '${script_file}': [Errno 2] No such file or directory\n`)
                send({ exit: 2 })
                return
            }
            await pyodide.runPythonAsync(`sys.path.insert(0, ${JSON.stringify(absolute_path(cwd, script_file).replace(/\/[^/]*$/, ""))})`)
            await pyodide.loadPackagesFromImports(script_content)
            send({ started: true })
            await pyodide.runPythonAsync(script_content, { filename: script_file })
            if (!force_interactive) {
                send({ exit: 0 })
                return
            }
        }

        const is_interactive = force_interactive || is_stdin_tty()

        if (!is_interactive) {
            // Piped non-interactive stdin
            const stdin_code = read_all_stdin()
            if (stdin_code.trim()) {
                await pyodide.loadPackagesFromImports(stdin_code)
                await pyodide.runPythonAsync(stdin_code)
            }
            send({ exit: 0 })
            return
        }

        // Interactive REPL
        write_stdout(`Python ${pyodide.runPython("import sys; sys.version")}\nType "help", "copyright", "credits" or "license" for more information.\n`)

        await pyodide.runPythonAsync(`
import code, sys
class JazuConsole(code.InteractiveConsole):
    def runcode(self, code_obj):
        try:
            exec(code_obj, self.locals)
        except SystemExit as e:
            raise e
        except BaseException:
            self.showtraceback()

__jazu_console__ = JazuConsole()
`)
        const pyconsole = pyodide.globals.get("__jazu_console__")

        let prompt = ">>> "
        while (true) {
            write_stdout(prompt)
            const raw = read_line_stdin()
            if (raw === "" && stdin_eof) {
                write_stdout("\n")
                break
            }

            const line = raw.replace(/[\r\n]+$/, "")
            const trimmed = line.trim()

            if (prompt === ">>> ") {
                if (trimmed === "exit()" || trimmed === "quit()") break
                if (trimmed === "exit" || trimmed === "quit") {
                    write_stdout("Use exit() or Ctrl-D (i.e. EOF) to exit\n")
                    continue
                }
                if (trimmed === "help") {
                    write_stdout("Type help() for interactive help, or help(object) for help about object.\n")
                    continue
                }
                if (trimmed === "clear" || trimmed === "clear()") {
                    write_stdout("\x1b[H\x1b[2J")
                    continue
                }
            }

            try {
                if (trimmed.startsWith("import ") || trimmed.startsWith("from ")) {
                    await pyodide.loadPackagesFromImports(trimmed)
                }
                const more = pyconsole.push(line)
                prompt = more ? "... " : ">>> "
            } catch (err: any) {
                if (err.type === "SystemExit") break
                prompt = ">>> "
            }
        }

        send({ exit: exit_code })
    } catch (err: any) {
        if (err.type === "SystemExit") {
            send({ exit: 0 })
        } else {
            write_stderr(String(err?.message || err) + "\n")
            send({ exit: 1 })
        }
    }
}
