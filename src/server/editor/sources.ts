/** Where installed plugins, themes and print layouts live inside content/, and safe content paths. */
import { readdirSync, readFileSync, existsSync, realpathSync } from "node:fs"
import { join, relative, dirname } from "node:path"
import { parse_xml, type xml_node } from "../../../shared/content/xml.ts"
import { inside } from "../../../shared/paths.ts"

export const package_tags = ["plugin", "theme", "print"]

export function content_tree(root: string): string[] {
    const found: string[] = []
    const visit = (directory: string): void => {
        if (!existsSync(directory)) return
        for (const item of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            if (item.name.startsWith(".") || item.name === "node_modules" || item.isSymbolicLink()) continue
            const path = join(directory, item.name)
            if (item.isDirectory()) visit(path)
            else if (item.isFile()) found.push(relative(root, path).replaceAll("\\", "/"))
        }
    }
    visit(join(root, "content"))
    return found
}

export function package_key(node: xml_node): string {
    return node.tag === "plugin" ? `plugin:${node.attrs.id ?? ""}` : node.tag === "theme" ? `theme:${node.attrs.name ?? ""}` : `print:${node.attrs.name ?? ""}:${node.attrs.lang ?? "*"}`
}

export type Unit = { path: string, directory: boolean, keys: string[], files: string[], roots: xml_node[] }

/** A unit is what one upload replaces or removes: a folder holding a single package XML, or a lone XML file beside others. */
export function package_units(root: string): { units: Unit[], loose: string[] } {
    const files = content_tree(root), xml = files.filter(name => name.endsWith(".xml"))
    const units = new Map<string, Unit>(), loose: string[] = []
    for (const name of xml) {
        let roots: xml_node[]
        try { roots = parse_xml(readFileSync(join(root, name), "utf8"), join(root, name)) } catch { continue }
        const declared = roots.filter(node => package_tags.includes(node.tag))
        if (!declared.length) continue
        if (declared.length !== roots.length) { loose.push(...declared.map(package_key)); continue }
        const folder = dirname(name).replaceAll("\\", "/")
        const directory = folder !== "content" && folder !== "content/packages" && (/^content\/packages\/[^/]+$/.test(folder) || xml.filter(other => other.startsWith(folder + "/")).length === 1)
        const path = directory ? folder : name
        const unit = units.get(path) ?? { path, directory, keys: [], files: directory ? files.filter(file => file.startsWith(folder + "/")) : [name], roots: [] }
        unit.keys.push(...declared.map(package_key)); unit.roots.push(...declared); units.set(path, unit)
    }
    return { units: [...units.values()], loose }
}

/** Plugin declarations on disk, without loading the whole site. */
export function plugin_nodes(root: string): xml_node[] {
    const seen = new Set<string>(), found: xml_node[] = []
    for (const name of content_tree(root)) {
        if (!name.endsWith(".xml")) continue
        try {
            for (const node of parse_xml(readFileSync(join(root, name), "utf8"), join(root, name))) {
                if (node.tag === "plugin" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(node.attrs.id ?? "") && !seen.has(node.attrs.id)) { seen.add(node.attrs.id); found.push(node) }
            }
        } catch { /* The site check reports malformed XML; one bad file must not hide the other plugins. */ }
    }
    return found
}

export function content_path(root: string, name: unknown): string {
    if (typeof name !== "string" || name.length > 512 || !name.startsWith("content/") || /[\\\x00-\x1f:*?"<>|]/.test(name) || name.split("/").some(part => !part || part.startsWith(".") || part === "node_modules")) throw new Error("Unsafe content path")
    const file = join(root, name)
    let parent = file
    while (!existsSync(parent)) parent = dirname(parent)
    if (!inside(join(root, "content"), file) || !inside(realpathSync(join(root, "content")), realpathSync(parent))) throw new Error("Content path escapes the content directory")
    return file
}
