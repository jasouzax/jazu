/** Generate the C lookup projection from the shared MIME registry. */
import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { mime_table } from "../../../shared/mime.ts"

export function mime_header(): string {
    const seen = new Set<string>(), rows: string[] = []
    for (const info of mime_table) for (const extension of info.extensions) {
        if (seen.has(extension)) throw new Error(`Duplicate MIME extension: ${extension}`)
        seen.add(extension)
        rows.push(`    {${JSON.stringify(extension)}, ${JSON.stringify(info.mime)}},`)
    }
    return `/* Generated from shared/mime.ts; edit the registry, not this projection. */\nstatic const mime_entry_t mime_table[] = {\n${rows.join("\n")}\n    {NULL, NULL}\n};\n`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (!process.argv[2]) throw new Error("Usage: program_mime.ts OUTPUT_HEADER")
    writeFileSync(process.argv[2], mime_header())
}
