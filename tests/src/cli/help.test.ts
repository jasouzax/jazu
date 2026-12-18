/* Help stays readable with and without terminal styling. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { stripVTControlCharacters } from "node:util"
import { help_text, version } from "../../../src/cli/run.ts"
import { actions } from "../../../src/cli/registry.ts"
import { parse_cli } from "../../../src/cli/parse.ts"

test("help shows every action and modifier in an aligned, connected tree", () => {
    const text = help_text(undefined, false)
    assert(text.startsWith("JAZU " + version + "\n\u2502 usage:"))
    assert(text.endsWith("\u2514 Copyright \u00a9 JAZU contributors"))
    assert(!text.includes("\x1b"))
    assert(text.split("\n").slice(1).every(line => /^[\u2502\u251c\u2514]/.test(line)))
    for (const action of actions) {
        assert(text.includes("\u251c " + action.word.padEnd(10) + "-" + action.letter + "  --" + action.word))
        const topic = help_text(action.word, false)
        const width = Math.max(10, ...action.modifiers.map(child => child.word.length))
        for (const [index, child] of action.modifiers.entries()) {
            const row = "\u2502 " + (index === action.modifiers.length - 1 ? "\u2514" : "\u251c") + " " + child.word.padEnd(width) + "  " + child.letter + "   -" + child.word
            assert(child.help.trim().length > 0)
            if (action.word !== "help") assert(child.help.length <= 82)
            const prefix = index === action.modifiers.length - 1 ? "\u2502     " : "\u2502 \u2502   "
            const suffix = child.value ? " <value>" : child.word === "completion" ? " <bash|zsh|fish>" : ""
            if (action.word === "help" && child.word !== "completion") assert(topic.includes(row + suffix + "\n"), row)
            else assert(topic.includes(row + suffix + "\n" + prefix + child.help), row)
            const operands = child.value ? ["value"] : action.word === "node" && ["new", "go"].includes(child.word) ? ["home"] : []
            const short = parse_cli(["-" + action.letter + child.letter, ...operands])
            const long = parse_cli(["--" + action.word + "-" + child.word, ...operands])
            assert.deepEqual(short, long)
        }
    }
    assert(text.split("\n").every(line => line.length <= 88))
})

test("terminal styling preserves plain layout and distinguishes guides, actions, modifiers, options and values", () => {
    const plain = help_text(undefined, false), colored = help_text(undefined, true)
    assert.equal(stripVTControlCharacters(colored), plain)
    for (const code of ["2", "1;36", "32", "33", "35"]) assert(colored.includes("\x1b[" + code + "m"))
    const topic = help_text("serve", false)
    assert(topic.includes("-tor <value>"))
    assert(!topic.includes("\u251c make"))
    assert.throws(() => help_text("unknown", false), /Unknown action/)
})

test("NO_COLOR suppresses escapes even on an interactive terminal", () => {
    const tty = Object.getOwnPropertyDescriptor(process.stdout, "isTTY")
    const no_color = process.env.NO_COLOR
    try {
        Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: true })
        delete process.env.NO_COLOR
        assert(help_text("make").includes("\x1b[2m"))
        process.env.NO_COLOR = "1"
        assert.equal(help_text("make"), help_text("make", false))
    } finally {
        if (tty) Object.defineProperty(process.stdout, "isTTY", tty)
        else Reflect.deleteProperty(process.stdout, "isTTY")
        if (no_color === undefined) delete process.env.NO_COLOR
        else process.env.NO_COLOR = no_color
    }
})

test("help follows development phases and omits repeated help-topic descriptions", () => {
    assert.deepEqual(actions.map(action => action.word), ["version", "help", "test", "make", "build", "gui", "serve", "cloud", "node", "all"])
    const overview = help_text(undefined, false), topic = help_text("help", false)
    let previous = -1
    for (const phase of ["PRE-CODE", "CODING", "USING", "SETTING UP"]) {
        const position = overview.indexOf("[" + phase + "]")
        assert(position > previous)
        previous = position
    }
    assert(topic.includes("Show help, optionally for an action like:"))
    assert(!topic.includes("Show help about"))
    assert(!overview.includes("Show help about"))
    assert(!topic.includes("[PRE-CODE]"))
    assert.equal(actions.find(action => action.word === "version")!.modifiers.length, 0)
    assert.deepEqual(actions.find(action => action.word === "help")!.modifiers.map(child => child.word), [...actions.map(action => action.word), "completion"])
})
