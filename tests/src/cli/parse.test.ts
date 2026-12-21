/* Public word/short/long forms normalize identically; all invalid syntax is rejected before dispatch. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { parse_cli, Syntax_Error } from "../../../src/cli/parse.ts"
import { actions, completion_words } from "../../../src/cli/registry.ts"
import { run_action } from "../../../src/cli/run.ts"

test("registry action and modifier words and letters are unique in their scopes", () => {
    for (const entries of [actions, ...actions.map(action => action.modifiers)]) {
        for (const key of ["word", "letter"] as const) assert.equal(new Set(entries.map(entry => entry[key])).size, entries.length)
    }
    assert.equal(new Set(completion_words()).size, completion_words().length)
})

test("GUI and serve login have equivalent word, short and long forms", () => {
    for (const [action, letter] of [["gui", "g"], ["serve", "s"]]) {
        const expected = parse_cli([action, "login"]).actions
        assert.deepEqual(parse_cli([`-${letter}l`]).actions, expected)
        assert.deepEqual(parse_cli([`--${action}-login`]).actions, expected)
    }
    const combined = parse_cli(["gui", "login", "debug", "--disable-gpu"])
    assert.deepEqual(combined.actions, parse_cli(["-glb"]).actions)
    assert.deepEqual(combined.electron_args, ["--disable-gpu"])
})

test("make on has equivalent word, short and long forms and requires exactly one file", () => {
    const expected = parse_cli(["make", "on", "content/projects.xml"]).actions
    for (const args of [["-mo", "content/projects.xml"], ["--make-on=content/projects.xml"], ["--make-on", "content/projects.xml"]]) assert.deepEqual(parse_cli(args).actions, expected)
    for (const args of [["make", "on"], ["-mo"], ["make", "on", "a.xml", "b.xml"], ["-mwo", "content/projects.xml"], ["-mw", "--make-on", "content/projects.xml"]]) assert.throws(() => parse_cli(args), Syntax_Error)
})
test("three grammar forms normalize to the same requests", () => {
    const verify = parse_cli(["cloud", "verify"])
    assert.deepEqual(parse_cli(["-cv"]).actions, verify.actions)
    assert.deepEqual(parse_cli(["--cloud-verify"]).actions, verify.actions)
    assert.equal(verify.options.plan, false)
    for (const [word, short] of [["setup", "-co"], ["recover", "-ca"]]) {
        assert.deepEqual(parse_cli([short]).actions, parse_cli(["cloud", word]).actions)
        assert.deepEqual(parse_cli([`--cloud-${word}`]).actions, parse_cli(["cloud", word]).actions)
    }
    for (const forms of [["make watch", "-mw", "--make-watch"], ["test components abc123", "-tp abc123", "--test-components=abc123"], ["help test", "-ht", "--help-test"], ["serve static :8080", "-ss :8080", "--serve-static=:8080"], ["node repo api", "-nra", "--node-repo-api"]]) {
        const parsed = forms.map(form => parse_cli(form.split(" ")).actions)
        assert.deepEqual(parsed[1], parsed[0]); assert.deepEqual(parsed[2], parsed[0])
    }
    assert.deepEqual(parse_cli(["test", "engi"]).actions, parse_cli(["-te"]).actions)
    assert.deepEqual(parse_cli(["--make", "-s", ":8080"]).actions.map(item => item.action), ["make", "serve"])
})
test("clusters scope modifiers, node selection remains ordered and GUI captures every remaining argument", () => {
    const parsed = parse_cli(["-mw", "-s", ":8080", "-cp", "-nra", "-g", "--disable-gpu", "--unknown-electron-flag"])
    assert.deepEqual(parsed.actions.map(item => item.action), ["make", "serve", "cloud", "node", "gui"])
    assert.equal(parsed.options.plan, false)
    assert.deepEqual(parsed.actions[2].modifiers, ["plan"])
    assert.deepEqual(parsed.electron_args, ["--disable-gpu", "--unknown-electron-flag"])
    assert.equal(parse_cli(["-p", "-c"]).options.plan, true)
    assert.deepEqual(parse_cli(["-ng", "home", "-ndr", "-ng", "pc", "-nr"]).actions.map(item => item.modifiers), [["go"], ["disable", "repo"], ["go"], ["repo"]])
    assert.deepEqual(parse_cli(["node", "go", "home", "node", "repo"]).actions, parse_cli(["-ng", "home", "-nr"]).actions)
    assert.deepEqual(parse_cli(["--gui", "--", "--kiosk"]).electron_args, ["--", "--kiosk"])
})
test("gui debug and -gb open developer tools and still pass the rest to Electron", () => {
    for (const args of [["gui", "debug"], ["-gb"], ["--gui-debug"]]) {
        const parsed = parse_cli(args)
        assert.deepEqual(parsed.actions.map(item => [item.action, item.modifiers]), [["gui", ["debug"]]], args.join(" "))
        assert.deepEqual(parsed.electron_args, [])
    }
    assert.deepEqual(parse_cli(["gui", "debug", "--disable-gpu"]).electron_args, ["--disable-gpu"])
    assert.deepEqual(parse_cli(["-gb", "--disable-gpu"]).electron_args, ["--disable-gpu"])
    assert.deepEqual(parse_cli(["gui"]).actions[0].modifiers, [])
    assert.deepEqual(parse_cli(["gui", "--disable-gpu"]).electron_args, ["--disable-gpu"], "other words still belong to Electron")
})
test("cloud verify cannot dispatch a combined publishing or deployment operation", async () => {
    for (const modifier of ["publish", "plan", "force", "keys"]) {
        const invocation = parse_cli(["cloud", "verify", modifier])
        await assert.rejects(run_action(invocation.actions[0], invocation, "unused"), /cannot be combined/)
    }
})

test("setup, recovery and explicit JWT rotation cannot dispatch a publishing operation", async () => {
    for (const action of ["setup", "recover"]) for (const modifier of ["publish", "plan", "force", "keys"]) {
        const invocation = parse_cli(["cloud", action, modifier])
        await assert.rejects(run_action(invocation.actions[0], invocation, "unused"), /separately/)
    }
    const invocation = parse_cli(["cloud", "recover", "--rotate_jwt"])
    await assert.rejects(run_action(invocation.actions[0], invocation, "unused"), /requires cloud setup/)
})

test("global configuration paths, scoped values and secret overrides preserve literal operands", () => {
    const parsed = parse_cli(["--serve-cert=cert file.pem", "--serve-key", "key file.pem", "-fc", "site.json", "-fe", "private.env", "--config.serve.port=9000", "--SERVER_SSH=user:a=@host:22", "--yes", "--detach", "--cli"])
    assert.equal(parsed.actions[0].values.cert, "cert file.pem")
    assert.equal(parsed.actions[0].values.key, "key file.pem")
    assert.equal(parsed.actions.length, 1)
    assert.equal(parsed.options.config, "site.json"); assert.equal(parsed.options.env, "private.env")
    assert.equal(parsed.config["serve.port"], "9000"); assert.equal(parsed.env.SERVER_SSH, "user:a=@host:22")
    assert(parsed.options.yes && parsed.options.detach && parsed.options.cli)
})
test("retired syntax, misspellings, ambiguous prefixes and misplaced words fail with exit code 2", () => {
    for (const args of [["make-host"], ["test:content"], ["deploy"], ["--make-wtach"], ["test", "c"], ["test", "content", "extra"], ["--make", "serve"], ["--make", "watch"], ["-ms"], ["--node-go"], ["--serve-cert"], ["--config.__proto__.x=true"], ["--make", "--bogus"]]) assert.throws(() => parse_cli(args), (error: any) => error instanceof Syntax_Error && error.code === 2, args.join(" "))
    assert.throws(() => parse_cli(["--make-wtach"]), /--make-watch/)
    assert.throws(() => parse_cli(["test", "conntent"]), /content/)
    assert.deepEqual(parse_cli(["build"]).actions[0], { action: "build", modifiers: [], operands: [], values: {} })
})

test("browser is a node role and does not swallow subsequent roles as test-browser operands",()=>{
    for(const words of [['api','browser','editor'],['browser','api','editor'],['browser','editor','api']]){
        const invocation=parse_cli(['node',...words])
        assert.deepEqual(invocation.actions[0].modifiers,words)
        assert.deepEqual(invocation.actions[0].operands,[])
    }
    assert.deepEqual(parse_cli(['test','browser','desk']).actions[0].operands,['desk'])
})

test("node inventory and lifecycle commands parse in word and flag forms without running role services",()=>{
    const cases=[['list','i'],['status','t'],['start','j'],['stop','k'],['restart','x'],['logs','f']]
    for(const [word,letter]of cases){
        const operands=word==='list'?[]:['windows-pc']
        const first=parse_cli(['node',word,...operands]),second=parse_cli(['-n'+letter,...operands])
        assert.deepEqual(first.actions,second.actions)
    }
    assert.equal(parse_cli(['node','logs','windows-pc','--lines','20','--json']).actions[0].values.lines,'20')
    assert.throws(()=>parse_cli(['node','list','unexpected']))
    assert.throws(()=>parse_cli(['--node-status-api']))
    assert.deepEqual(parse_cli(['node','go','home','restart']).actions.map(item=>item.modifiers),[['go'],['restart']])
})
