/* Authoring vocabulary for <window>. */
import type { Tag_Rule } from "../rule.ts"

export const window_rule: Tag_Rule = {
    attrs: ["id","head","mode","icon","name","accept","type","view","edit","split","path","full","data","save","flow","files","folder","output","autorun"],
    required: [],
    children: [],
    bools: ["view","edit","full","save","flow","files","folder"],
}
