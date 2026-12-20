/** Cheap isolated output snapshots. Build writes replace links rather than mutating served files. */
import { readdirSync, mkdirSync, existsSync, realpathSync, rmSync, linkSync, copyFileSync } from "node:fs"
import { join } from "node:path"
import { output_directory, inside } from "../../../shared/paths.ts"

export function snapshot_output(root: string, served: string, staged: string): void {
    const out = output_directory(root, served), stage = output_directory(root, staged)
    if (out === stage || inside(out, stage) || inside(stage, out)) throw new Error("Editor staging must be separate from the served output")
    if (existsSync(stage)) { if (!inside(realpathSync(root), realpathSync(stage))) throw new Error("Unsafe editor stage"); rmSync(stage, { recursive: true }) }
    mkdirSync(stage, { recursive: true })
    if (!existsSync(out)) return
    const visit = (from: string, to: string): void => {
        for (const item of readdirSync(from, { withFileTypes: true })) {
            if (item.isSymbolicLink()) throw new Error("Editor output snapshots cannot contain symbolic links")
            const source = join(from, item.name), destination = join(to, item.name)
            if (item.isDirectory()) { mkdirSync(destination); visit(source, destination) }
            else if (item.isFile()) {
                // The small output manifest is updated independently of write_files().
                if (item.name === ".jazu_output.json") copyFileSync(source, destination)
                else { try { linkSync(source, destination) } catch { copyFileSync(source, destination) } }
            }
        }
    }
    visit(out, stage)
}
