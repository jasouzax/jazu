/* Authoring vocabulary for <research>: an optional header, abstract and keywords, then nested <point> sections. */
import type { Tag_Rule } from "../rule.ts"
export const research_rule: Tag_Rule = {
    attrs: ["kind"],
    required: [],
    children: ["header", "abstract", "keywords", "point", "window", "ref", "note"],
}
