/* Packaging has a positive source allowlist and rejects dependency links outside the installed runtime. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { native_build, stage_application } from "../../../../src/action/build/native.ts"

test("a failed native build removes its partial dependency staging without deleting other artifacts", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-native-failure-")), source = join(root, "source")
    try {
        mkdirSync(source)
        writeFileSync(join(source, "package.json"), '{"jazu_build":{"infra_revision":42}}')
        mkdirSync(join(source, "src")); writeFileSync(join(source, "src/main.ts"), "synthetic staging input")
        const retained = join(root, ".cache/native/build-existing/jazu")
        mkdirSync(retained, { recursive: true }); writeFileSync(join(retained, "BUILD.json"), "retained")
        // Missing dependencies fail after source staging has started.
        await assert.rejects(native_build(root, { source }), /npm ci/)
        assert.deepEqual(readdirSync(join(root, ".cache/native")), ["build-existing"])
        assert.equal(readFileSync(join(retained, "BUILD.json"), "utf8"), "retained")
    } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) }
})

test("native staging includes runtime code and program artifacts while excluding authored/private/generated inputs", () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-native-stage-")), source = join(root, "source"), stage = join(root, "stage")
    const put = (name: string, value = "synthetic") => { const file = join(source, name); mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, value) }
    try {
        put("package.json", '{"version":"1.2.3","license":"AGPL-3.0-only","dependencies":{"safe":"1.0.0"}}'); put("tsconfig.json", "{}")
        put("LICENSE", "Synthetic software license"); put("LICENSING.md", "Synthetic licensing scope")
        for (const file of ["src/main.ts", "shared/content/schema.ts", "shared/host/pty_shim.py", "src/server/assets/terminal.bashrc", "engine/index.ts", "desk/main.ts", "cloud/db/migrations/0001.sql", "extension/manifest.json", "node_modules/safe/dist/main.js", "build/tool/tool.wasm"]) put(file)
        for (const file of [".env", "config.json", "content/private.xml", "dist/index.html", ".cache/provider-plan", "cloud/infra/terraform.tfvars", "cloud/infra/private.tfstate", "cloud/.dev.vars", "node_modules/safe/.env", "node_modules/safe/.npmrc", "src/server/user_data/profile", "build/tool/vendor/source.c"]) put(file, "synthetic-private-marker")
        stage_application(source, stage, 123)
        assert.equal(readFileSync(join(stage, "LICENSE"), "utf8"), "Synthetic software license")
        assert.equal(readFileSync(join(stage, "LICENSING.md"), "utf8"), "Synthetic licensing scope")
        assert(existsSync(join(stage, "shared/content/schema.ts"))); assert(existsSync(join(stage, "node_modules/safe/dist/main.js"))); assert(existsSync(join(stage, "build/tool/tool.wasm")))
        assert.equal(readFileSync(join(stage, "shared/host/pty_shim.py"), "utf8"), "synthetic")
        assert.equal(readFileSync(join(stage, "src/server/assets/terminal.bashrc"), "utf8"), "synthetic")
        for (const file of [".env", "config.json", "content", "dist", ".cache", "cloud/infra/terraform.tfvars", "cloud/infra/private.tfstate", "cloud/.dev.vars", "node_modules/safe/.env", "node_modules/safe/.npmrc", "src/server/user_data", "build/tool/vendor"]) assert(!existsSync(join(stage, file)), file)
        const manifest = JSON.parse(readFileSync(join(stage, "package.json"), "utf8")); assert.equal(manifest.main, "src/cli/bootstrap.cjs"); assert.equal(manifest.jazu_build.infra_revision, 123); assert.match(manifest.jazu_build.built_at, /^\d{4}-\d{2}-\d{2}T/)
        assert.equal(manifest.license, "AGPL-3.0-only")
    } finally { rmSync(root, { recursive: true, force: true }) }
})
test("a dependency junction outside node_modules cannot drag unrelated files into the executable", () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-native-link-")), source = join(root, "source"), outside = join(root, "outside")
    try {
        mkdirSync(join(source, "node_modules"), { recursive: true }); mkdirSync(outside); writeFileSync(join(outside, "private.txt"), "synthetic")
        symlinkSync(outside, join(source, "node_modules/escape"), process.platform === "win32" ? "junction" : "dir")
        assert.throws(() => stage_application(source, join(root, "stage"), 1), /symlink escapes/)
    } finally { rmSync(root, { recursive: true, force: true }) }
})
test("a source alias cannot turn private inputs inside the checkout into packaged application code",()=>{
    const root=mkdtempSync(join(tmpdir(),"jazu-native-private-alias-")),source=join(root,"source"),secret=join(source,".env.private")
    try{
        mkdirSync(join(source,"src"),{recursive:true});mkdirSync(secret);writeFileSync(join(secret,"private.txt"),"synthetic private input")
        symlinkSync(secret,join(source,"src/alias"),process.platform==="win32"?"junction":"dir")
        assert.throws(()=>stage_application(source,join(root,"stage"),1),/private runtime data/)
        assert(!existsSync(join(root,"stage/src/alias/private.txt")))
    }finally{rmSync(root,{recursive:true,force:true})}
})
