import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { parseHTML } from "linkedom"
import { packNames } from "uisfx"
import { click_cue } from "../../../desk/site/sfx.ts"

test("each selectable theme names its sound pack", () => {
    for (const [theme, pack] of [["default", "mechanical"], ["fresh", "cinematic"], ["memory", "dreamy"], ["vscodium", "studio"]]) {
        const xml = readFileSync(`content/themes/${theme}/${theme}.xml`, "utf8")
        assert.equal(/--sfx-pack:\s*([\w-]+)/.exec(xml)?.[1], pack, theme)
        assert(packNames.includes(pack as typeof packNames[number]))
    }
})

test("clicks map to cues and form controls wait for change", () => {
    const { document } = parseHTML(`<body><button id="plain"><span></span></button><a href="/x">x</a><button id="head_exit"></button>
        <details open><summary>s</summary></details><button aria-disabled="true" id="off"></button><input type="checkbox"><p></p></body>`)
    const cue = (selector: string) => click_cue(document.querySelector(selector) as unknown as Element)
    assert.equal(cue("#plain span"), "press")
    assert.equal(cue("a"), "forward")
    assert.equal(cue("#head_exit"), "close")
    assert.equal(cue("summary"), "close")
    assert.equal(cue("#off"), "blocked")
    assert.equal(cue("input"), null)
    assert.equal(cue("p"), null)
})
