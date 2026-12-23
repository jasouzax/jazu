/** Install, replace and remove uploaded plugins, themes and print layouts. A change that no longer builds is rolled back. */
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, cpSync } from "node:fs"
import { join, dirname } from "node:path"
import { transformSync } from "esbuild"
import { randomUUID } from "node:crypto"
import { parse_xml } from "../../../shared/content/xml.ts"
import { package_units, package_key, package_tags, content_path, type Unit } from "./sources.ts"
import { unzip } from "./zip.ts"
import { validate_site } from "./validate.ts"
import type { Cms_Package } from "../../../shared/content/editor.ts"

export function list_packages(root: string): Cms_Package[] {
    return package_units(root).units.map(unit => ({ path: unit.path, items: unit.keys.map(key => key === "theme:" ? "theme (shared styles)" : key.replace(/:\*$/, "")), private: unit.roots.some(node => node.attrs.private === "true") }))
}

export type Package_Change = { written: string[], removed: string[] }

function read_package(bytes: Buffer, filename: string): { files: Map<string, Buffer>, keys: string[] } {
    const zipped = bytes.length > 3 && bytes.readUInt32LE(0) === 0x04034b50
    if (!zipped && !/\.xml$/i.test(filename)) throw new Error("Upload a .zip or .xml package")
    const files = zipped ? unzip(bytes) : new Map([["package.xml", bytes]]), keys: string[] = []
    for (const [name, data] of files) {
        if (!name.toLowerCase().endsWith(".xml")) continue
        if (!name.endsWith(".xml")) throw new Error(`Name XML files with a lowercase .xml extension: ${name}`)
        for (const node of parse_xml(data.toString("utf8"), name)) {
            if (!package_tags.includes(node.tag)) throw new Error(`A package holds only <plugin>, <theme> and <print>, not <${node.tag}>; edit other content in the manager`)
            const key = package_key(node)
            if (keys.includes(key)) throw new Error(`The package declares ${key} twice`)
            keys.push(key)
        }
    }
    if (!keys.length) throw new Error("The package declares no plugin, theme or print layout")
    return { files, keys }
}

async function transaction(root: string, units: Unit[], files: Map<string, Buffer>, destination: string, drafts: ReadonlyMap<string, string | null>): Promise<Package_Change> {
    const backup = join(root, ".server", "editor", "trash", randomUUID()), written: string[] = []
    const restore: string[] = []
    try {
        for (const unit of units) {
            content_path(root, unit.path)
            cpSync(join(root, unit.path), join(backup, unit.path), { recursive: true })
            restore.push(unit.path)
            rmSync(join(root, unit.path), { recursive: true })
        }
        for (const [name, data] of files) {
            const path = `${destination}/${name}`, file = content_path(root, path)
            if (existsSync(file)) throw new Error(`${path} already exists`)
            mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data); written.push(path)
        }
        await validate_site(root, new Map())
        // Saved drafts must still build too, or the next Publish would fail on them.
        if (drafts.size) await validate_site(root, drafts)
    } catch (error) {
        for (const path of written) rmSync(join(root, path), { force: true })
        if (written.length && destination.startsWith("content/packages/") && !restore.includes(destination)) rmSync(join(root, destination), { recursive: true, force: true })
        for (const path of restore) cpSync(join(backup, path), join(root, path), { recursive: true })
        rmSync(backup, { recursive: true, force: true })
        throw error
    }
    rmSync(backup, { recursive: true, force: true })
    return { written, removed: units.flatMap(unit => unit.files).filter(file => !written.includes(file)) }
}

export async function install_package(root: string, bytes: Buffer, filename: string, drafts: ReadonlyMap<string, string | null> = new Map()): Promise<Package_Change> {
    const { files, keys } = read_package(bytes, filename)
    const { units, loose } = package_units(root)
    const clash = keys.find(key => loose.includes(key))
    if (clash) throw new Error(`${clash} is declared inside a content file; move it out first`)
    const replaced = units.filter(unit => unit.keys.some(key => keys.includes(key)))
    for (const unit of replaced) {
        const lost = unit.keys.filter(key => !keys.includes(key))
        if (lost.length) throw new Error(`Replacing ${unit.path} would also remove ${lost.join(", ")}; include them in the package`)
    }
    let destination = replaced.length === 1 && replaced[0].directory ? replaced[0].path : ""
    if (!destination) {
        const base = `content/packages/${keys[0].replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase()}`
        destination = base
        for (let index = 2; existsSync(join(root, destination)) && !replaced.some(unit => unit.path === destination); index++) destination = `${base}-${index}`
    }
    return transaction(root, replaced, files, destination, drafts)
}

export async function remove_package(root: string, path: string, drafts: ReadonlyMap<string, string | null> = new Map()): Promise<Package_Change> {
    const unit = package_units(root).units.find(unit => unit.path === path)
    if (!unit) throw new Error("Unknown package")
    return transaction(root, [unit], new Map(), "content/packages/none", drafts)
}

/** Writes or deletes one file. A package's file is put back if its script or the site no longer builds. */
export async function write_checked(root: string, name: string, drafts: ReadonlyMap<string, string | null>, write: () => void): Promise<void> {
    if (!package_units(root).units.some(unit => unit.directory && name.startsWith(unit.path + "/"))) return write()
    const file = join(root, name), before = existsSync(file) ? readFileSync(file) : null
    try {
        write()
        const script = /\.[cm]?([jt])s$/i.exec(name)
        if (script && existsSync(file)) transformSync(readFileSync(file, "utf8"), { loader: script[1].toLowerCase() === "t" ? "ts" : "js" })
        await validate_site(root, new Map())
        if (drafts.size) await validate_site(root, drafts)
    } catch (error) {
        if (before) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, before) } else rmSync(file, { force: true })
        throw error
    }
}
