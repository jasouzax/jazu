/* The few config.json values the content manager may change. */
import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { resolve_config } from "../../../shared/config.ts"
import { validate_site, load_model } from "./validate.ts"

export const setting_keys = ["site_name", "base_url", "default_theme", "owner.name", "owner.email", "owner.location", "owner.github"]
const revision = (source: string) => createHash("sha256").update(source).digest("hex")

export async function read_settings(root: string): Promise<{ revision: string, values: Record<string, string>, themes: string[] }> {
    const source = readFileSync(join(root, "config.json"), "utf8"), config = JSON.parse(source)
    const values = Object.fromEntries(setting_keys.map(key => [key, String(key.split(".").reduce((at, part) => at?.[part], config) ?? "")]))
    const model = await load_model(root, new Map())
    const themes = model.themes.map(node => node.attrs.name).filter(name => name && (config.themes === "all" || config.themes?.includes(name)))
    return { revision: revision(source), values, themes: [...new Set([values.default_theme, ...themes])].filter(Boolean) }
}

/** Keeps the file's formatting, and puts it back if the site no longer builds. */
export async function write_settings(root: string, expected: string | undefined, text: string | undefined, drafts: ReadonlyMap<string, string | null>): Promise<void> {
    const file = join(root, "config.json"), source = readFileSync(file, "utf8")
    if (revision(source) !== expected) throw new Error("The settings changed; reload them before saving")
    const config = JSON.parse(source)
    for (const [key, value] of Object.entries(JSON.parse(text || "{}"))) {
        if (!setting_keys.includes(key) || typeof value !== "string") throw new Error(`Unknown setting ${key}`)
        const [first, second] = key.split(".")
        // A value that was never set stays absent while it is empty.
        if (value === "" && (second ? config[first]?.[second] : config[first]) === undefined) continue
        if (second) (config[first] ??= {})[second] = value; else config[first] = value
    }
    resolve_config(structuredClone(config))
    writeFileSync(file, JSON.stringify(config, null, 2) + (source.endsWith("\n") ? "\n" : ""))
    try {
        await validate_site(root, new Map())
        if (drafts.size) await validate_site(root, drafts)
    } catch (error) { writeFileSync(file, source); throw error }
}
