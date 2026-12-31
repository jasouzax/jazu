/* Vocabulary that installed plugins add to content, shared by validation, the generator and the CMS forms. No I/O. */
import type { Tag_Rule } from "./rule.ts"

export const field_types = ["text", "long", "bool", "file", "url"] as const
export type Field_Type = typeof field_types[number]
export type Component_Def = { tag: string, plugin: string, label: string, fields: { name: string, type: Field_Type }[], required: string[], children: string[] }
export type Extensions = { rules: Record<string, Tag_Rule>, components: Map<string, Component_Def>, top: Set<string> }

// Names that already mean something in content: built-in tags, hero reading markup and research blocks.
const taken = new Set(("jazu page theme project event note print plugin case component action desk edge entry expertise font foot hero item layer map menu node palette pipeline point research " +
    "skill slide stack step style sym window scene p br b i u s em strong a ul ol li code pre span div h1 h2 h3 h4 h5 h6 blockquote hr img table thead tbody tr th td header abstract keywords equ fig").split(" "))

export function component_name_ok(tag: string): boolean {
    return /^[a-z][a-z0-9_]{1,31}$/.test(tag) && !taken.has(tag)
}

/** `fields="title, cover:file, intro:long"`; the type defaults to text. */
export function parse_fields(value = ""): Component_Def["fields"] {
    const names = new Set<string>()
    return value.split(",").map(part => part.trim()).filter(Boolean).map(part => {
        const [name, type = "text"] = part.split(":").map(piece => piece.trim())
        if (!/^[a-z][a-z0-9_-]*$/.test(name) || names.has(name) || !(field_types as readonly string[]).includes(type)) throw new Error(`invalid component field "${part}"`)
        names.add(name)
        return { name, type: type as Field_Type }
    })
}
