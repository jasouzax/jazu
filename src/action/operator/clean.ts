/* Existing CLI clean behavior, owned by its step. */
import { join } from "node:path"
import { rmSync, existsSync, readdirSync } from "node:fs"
import { output_directory, inside } from "../../../shared/paths.ts"
import { realpathSync } from "node:fs"
import type { flags } from "../../cli/config.ts"

export async function clean_command(root: string, flags: flags): Promise<void> {
    const out = output_directory(root, String(flags.out ?? "dist"))
    if (existsSync(out) && !existsSync(join(out, ".jazu_output.json"))) throw new Error("Refusing to clean output without .jazu_output.json")
    const outputs = [out]
    // Review and cloud outputs use the same manifest contract. Never delete an arbitrary dist-* folder.
    if (flags.out === undefined) for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name.startsWith("dist-") && existsSync(join(root, entry.name, ".jazu_output.json"))) outputs.push(output_directory(root, entry.name))
    }
    const cache = join(root, ".cache")
    if (existsSync(cache) && !inside(realpathSync(root), realpathSync(cache))) throw new Error("Cache junction escapes project")
    for (const output of outputs) rmSync(output, { recursive: true, force: true, maxRetries: 3 })
    rmSync(cache, { recursive: true, force: true })
    return
}
