/* Authoring vocabulary for <note>. */
import type { Tag_Rule } from "../rule.ts"

export const note_rule: Tag_Rule = {
    attrs: ["id","name","date","icon","info","lang","print","private","noindex","description"],
    required: ["id","name"],
    children: ["menu","window","note","scene"],
    bools: ["private", "noindex"],
}
