/* Authoring vocabulary for <point>: one navigable item of the research paper (its depth sets the heading level). */
import type { Tag_Rule } from "../rule.ts"
export const point_rule: Tag_Rule = {
    attrs: ["name", "id"],
    required: ["name"],
    children: ["point", "p", "equ", "fig", "table", "code", "ol", "ul"],
}
