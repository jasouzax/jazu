/* Authoring vocabulary for <print>. `print` names the menu whose map prints with this layout (e.g. overview). */
import type { Tag_Rule } from "../rule.ts"
export const print_rule: Tag_Rule = {
    attrs: ["name","lang","size","layout","print"],
    required: ["name"],
    children: ["style","font"],
}
