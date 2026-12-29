/** Run genuine Pyodide CPython or LLVM Clang through the existing isolated worker kernel. */
import type { desk_window } from "../index.ts"
import { local_program } from "./development/session.ts"
import { program_view } from "./development/view.ts"
import { filesystem_initialized } from "../fs/opfs.ts"
import { make_fs } from "../fs/vfs.ts"
import { start_process, kill, kernel, type proc } from "../kernel/process.ts"

/** Batch folder outputs keep compiled artifacts instead of running each executable. */
export async function compile_collection_file(file: Blob, language: "python" | "c", signal: AbortSignal): Promise<Blob> {
    await filesystem_initialized(); signal.throwIfAborted()
    const fs = make_fs(() => []), directory = `/tmp/compile-${crypto.randomUUID()}`
    await fs.mkdir(directory)
    let process: proc | undefined, deadline: ReturnType<typeof setTimeout> | undefined
    const abort = () => { if (process) kill(process.pid) }
    signal.addEventListener("abort", abort, { once: true })
    try {
        const source = `${directory}/source.${language === "c" ? "c" : "py"}`, output = `${directory}/output.${language === "c" ? "wasm" : "pyc"}`
        await fs.write(source, await file.text()); signal.throwIfAborted()
        process = start_process(language === "c" ? ["clang", source, "-o", output] : ["python3", "-c", `import py_compile; py_compile.compile('${source}', cfile='${output}', doraise=True)`], { root: true, cwd: directory, env: { PATH: "/bin", HOME: "/home/user" } })
        deadline = setTimeout(() => kill(process!.pid, 124), 120000)
        const code = await process.done; signal.throwIfAborted()
        if (code !== 0) throw new Error(process.screen.map(line => line.text).join("").slice(-4000) || `Compiler exited ${code}`)
        const bytes = await fs.read_bytes!(output)
        return new Blob([new Uint8Array(bytes)], { type: language === "c" ? "application/wasm" : "application/x-python-code" })
    } finally {
        clearTimeout(deadline); signal.removeEventListener("abort", abort)
        if (process) { kill(process.pid); kernel.table.delete(process.pid) }
        await fs.remove(directory, true).catch(() => {})
    }
}
export function development_body(item: desk_window, signal: AbortSignal): HTMLElement {
    return program_view(local_program(item), signal)
}
