/* Help stays readable with and without terminal styling. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { stripVTControlCharacters } from "node:util"
import { help_text, version } from "../../../src/cli/run.ts"
import { actions, completion_words } from "../../../src/cli/registry.ts"
import { parse_cli } from "../../../src/cli/parse.ts"

test("help shows every action and modifier in an aligned, connected tree", () => {
    const text = help_text(undefined, false)
    assert(text.startsWith("JAZU " + version + "\n\u2502 usage:"))
    assert(text.endsWith("\u2514 License: AGPL-3.0-only (see LICENSE)"))
    assert(!text.includes("\x1b"))
    assert(text.split("\n").slice(1).every(line => /^[\u2502\u251c\u2514]/.test(line)))
    for (const action of actions) {
        assert(text.includes("\u251c " + action.word.padEnd(10) + "-" + action.letter + "  --" + action.word))
        const topic = help_text(action.word, false)
        const width = Math.max(10, ...action.modifiers.map(child => child.word.length))
        const groups = [...new Set(action.modifiers.map(child => child.group))]
        for (const child of action.modifiers) {
            const siblings = action.modifiers.filter(item => item.group === child.group)
            const last = child === siblings.at(-1)
            const parent = child.group === undefined ? "│ " : child.group === groups.at(-1) ? "│   " : "│ │ "
            const row = parent + (last ? "└" : "├") + " " + child.word.padEnd(width) + "  " + child.letter + "   -" + child.word
            assert(child.help.trim().length > 0)
            if (action.word !== "help") assert(child.help.length <= 80)
            const prefix = parent + (last ? "    " : "│   ")
            const suffix = child.value ? " <value>" : child.word === "completion" ? " <bash|zsh|fish>" : ""
            if (action.word === "help" && child.word !== "completion") assert(topic.includes(row + suffix + "\n"), row)
            else assert(topic.includes(row + suffix + "\n" + prefix + child.help), row)
            assert.equal(topic.split("\n").filter(line => line === row + suffix).length, 1)
            const operands = child.value ? ["value"] : action.word === "node" && ["new", "go"].includes(child.word) ? ["home"] : []
            const short = parse_cli(["-" + action.letter + child.letter, ...operands])
            const long = parse_cli(["--" + action.word + "-" + child.word, ...operands])
            assert.deepEqual(short, long)
        }
        assert(topic.split("\n").every(line => line.length <= 88), action.word)
    }
    assert(text.split("\n").every(line => line.length <= 88))
})

test("terminal styling preserves plain layout and distinguishes guides, actions, modifiers, options and values", () => {
    const plain = help_text(undefined, false), colored = help_text(undefined, true)
    assert.equal(stripVTControlCharacters(colored), plain)
    for (const action of actions) assert.equal(stripVTControlCharacters(help_text(action.word, true)), help_text(action.word, false))
    for (const code of ["2", "1;36", "32", "33", "35"]) assert(colored.includes("\x1b[" + code + "m"))
    const topic = help_text("serve", false)
    assert(topic.includes("-tor <value>"))
    assert(!topic.includes("\u251c make"))
    assert.throws(() => help_text("unknown", false), /Unknown action/)
})

test("group and option headings use dim styling without bold", () => {
    const overview = help_text(undefined, true), test_help = help_text("test", true), node_help = help_text("node", true)
    assert(overview.includes("\x1b[2m[PRE-CODE]\x1b[0m"))
    for (const [text, heading] of [
        [test_help, "architecture review"], [test_help, "requirements review"],
        [node_help, "services and roles"], [node_help, "inventory and logs"], [node_help, "options"],
    ]) {
        assert(text.includes("\x1b[2m" + heading + "\x1b[0m"), heading)
        assert(!text.includes("\x1b[1m" + heading), heading)
    }
    assert(!overview.includes("\x1b[1;2m"))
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

test("workflow groups preserve nested guides and remain separate from command syntax", () => {
    const topic = help_text("test", false)
    assert(topic.includes([
        "│ ├ architecture review",
        "│ │ ├ components  p   -components",
        "│ │ │   Audit component states and specification history",
        "│ │ └ graph       g   -graph",
        "│ │     Generate the source dependency graph",
        "│ │",
        "│ ├ requirements review",
    ].join("\n")))
    assert(topic.includes([
        "│ └ infrastructure validation",
        "│   └ terraform   f   -terraform",
        "│       Initialize and validate the Terraform configuration",
    ].join("\n")))
    for (const action of actions) {
        const groups = action.modifiers.map(child => child.group).filter((group, index, all) => index === 0 || group !== all[index - 1])
        assert.equal(new Set(groups).size, groups.length, action.word + " repeats a group")
        if (action.modifiers.some(child => child.group)) assert(action.modifiers.every(child => child.group), action.word)
    }
    assert.throws(() => parse_cli(["test", "architecture review"]), /Unexpected/)
    assert(!completion_words().some(word => word.includes("review")))
    assert(!help_text("help", false).includes("architecture review"))
    assert(!help_text("make", false).includes("│ │ └ watch"))
})

test("node help orders recent operations and groups its policy options without losing flags", () => {
    const node = actions.find(action => action.word === "node")!
    assert.deepEqual(node.modifiers.map(child => child.word), [
        "new", "list", "go", "services", "repo", "api", "pipeline", "browser", "editor", "people",
        "access", "users", "listener", "start", "status", "logs", "admin", "custom", "restart", "update", "stop", "disable",
    ])
    const topic = help_text("node", false)
    assert(topic.indexOf("services and roles") < topic.indexOf("planned roles"))
    assert(topic.includes("│ │ ├ --set-member <account:rights>\n│ │ │   Add a member or replace that member's rwx rights"))
    assert(topic.includes("│ └ legacy access\n│   ├ --owner <boolean>"))
    for (const flag of [
        "--json", "--inspect", "--role", "--lines", "--passkeys", "--users", "--owner", "--guest", "--guest-root",
        "--owners", "--members", "--member-root", "--add-owner", "--remove-owner", "--set-member", "--remove-member", "--project",
    ]) {
        const labels = topic.split("\n").filter(line => new RegExp("[├└] " + flag + "(?: |$)").test(line))
        assert.equal(labels.length, 1, flag)
    }
})
