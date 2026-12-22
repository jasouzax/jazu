/* Authoring vocabulary for <component>: a page tag that an installed plugin adds. */
import type { Tag_Rule } from "../rule.ts"

export const component_rule: Tag_Rule = {
    attrs: ["tag","label","fields","required","children"],
    required: ["tag"],
    children: [],
}
