import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { inspect_state, activate_state, connect_state, s3_headers } from "../../../../src/action/cloud/state.ts"
import { spawnSync } from "node:child_process"
import { resolve } from "node:path"
import type { site_config } from "../../../../shared/config.ts"

const config = { base_url: "https://example.com", deploy: { worker_name: "example" } } as site_config
const env = { CLOUDFLARE_ACCOUNT_ID: "a".repeat(32), CLOUDFLARE_API_TOKEN: "private-token", R2_ACCESS_KEY_ID: "private-access", R2_SECRET_ACCESS_KEY: "private-secret" }
const state = { version: 4, lineage: "original", serial: 2, resources: [], outputs: {} }
function fixture() {
    const root = mkdtempSync(join(tmpdir(), "jazu-state-")), dir = join(root, ".cache/cloud/source/cloud/infra")
    mkdirSync(dir, { recursive: true })
    return { root, dir, close() { rmSync(root, { recursive: true, force: true }) } }
}
test("fresh state plans never create buckets or write backend credentials", async () => {
    const f = fixture(), calls: string[] = []
    try {
        const request = (async (_url: unknown, options: RequestInit = {}) => { calls.push(options.method || "GET"); return new Response("", { status: 404 }) }) as typeof fetch
        const info = await inspect_state(f.root, config, env, { plan: true, deployed: false }, request)
        assert.equal(info.mode, "new")
        const backend = await activate_state(info, request)
        assert.deepEqual(calls, ["GET"])
        assert.equal(existsSync(join(f.dir, "jazu_backend.tf.json")), false)
        assert.equal(backend.env.AWS_SECRET_ACCESS_KEY, env.R2_SECRET_ACCESS_KEY)
    } finally { f.close() }
})
test("migration preserves the original state and enables native lockfiles without force", async () => {
    const f = fixture(), calls: string[] = []
    try {
        const original = JSON.stringify(state); writeFileSync(join(f.dir, "terraform.tfstate"), original)
        const request = (async (_url: unknown, options: RequestInit = {}) => { calls.push(options.method || "GET"); return new Response("", { status: options.method === "POST" ? 200 : 404 }) }) as typeof fetch
        const info = await inspect_state(f.root, config, env, { plan: false, deployed: true }, request)
        assert.equal(info.mode, "migrate")
        const backend = await activate_state(info, request)
        assert.equal(backend.migrate, join(f.dir, "terraform.tfstate"))
        assert.equal(readFileSync(backend.migrate!, "utf8"), original)
        const text = readFileSync(join(f.dir, "jazu_backend.tf.json"), "utf8")
        assert.equal(JSON.parse(text).terraform.backend.s3.use_lockfile, true)
        for (const secret of Object.values(env).filter(value => value.startsWith("private"))) assert.equal(text.includes(secret), false)
        assert.deepEqual(calls, ["GET", "POST"])
    } finally { f.close() }
})
test("missing deployed state and conflicting remote lineage or contents fail without writes", async () => {
    const f = fixture()
    try {
        const missing = (async () => new Response("", { status: 404 })) as typeof fetch
        await assert.rejects(inspect_state(f.root, config, env, { plan: false, deployed: true }, missing), /no recoverable/)
        writeFileSync(join(f.dir, "terraform.tfstate"), JSON.stringify(state))
        for (const remote of [{ ...state, lineage: "different" }, { ...state, serial: 1 }, { ...state, resources: [{ changed: true }] }]) {
            const request = (async (url: unknown) => String(url).includes("api.cloudflare") ? new Response("{}") : Response.json(remote)) as typeof fetch
            await assert.rejects(inspect_state(f.root, config, env, { plan: false, deployed: true }, request), /conflict/)
        }
    } finally { f.close() }
})
test("state reads use deterministic signed requests and bounded remote content", async () => {
    const url = new URL("https://example.r2.cloudflarestorage.com/bucket/example/terraform.tfstate")
    const headers = s3_headers(url, "access", "secret", new Date("2026-01-01T00:00:00Z"))
    assert.equal(headers.get("x-amz-date"), "20260101T000000Z")
    assert.match(headers.get("authorization")!, /Credential=access\/20260101\/auto\/s3\/aws4_request/)
    assert.equal(headers.get("authorization")!.includes("secret"), false)
    const f = fixture()
    try {
        const request = (async (url: unknown) => String(url).includes("api.cloudflare") ? new Response("{}") : new Response(new Uint8Array(32 * 1024 * 1024 + 1))) as typeof fetch
        await assert.rejects(inspect_state(f.root, config, env, { plan: true, deployed: true }, request), /32 MiB/)
    } finally { f.close() }
})

test("failed backend initialization retains imported state and a byte-identical backup", async () => {
    const f = fixture(), original = JSON.stringify(state)
    try {
        writeFileSync(join(f.dir, "terraform.tfstate"), original)
        const request = (async (_url: unknown, init?: RequestInit) => new Response("{}", { status: init?.method === "POST" ? 200 : 404 })) as typeof fetch
        const info = await inspect_state(f.root, config, env, { plan: false, deployed: true }, request)
        await assert.rejects(connect_state(info, (_args, _env, _capture, directory) => {
            assert.equal(directory, join(f.root, ".cache/cloud/backend-migration"))
            assert(!existsSync(join(directory!, "terraform.tfstate")))
            throw new Error("backend unavailable")
        }, request), /backend unavailable/)
        assert.equal(readFileSync(join(f.dir, "terraform.tfstate"), "utf8"), original)
        assert(existsSync(join(f.dir, "jazu_state_migration.json")))
        const imports = readFileSync(join(f.dir, "jazu_state_import.tf"), "utf8")
        assert.match(imports, /^import \{\n\s+to = /)
        assert.match(imports, /\n\s+id = /)
        const retry = await inspect_state(f.root, config, env, { plan: false, deployed: true }, request)
        assert.equal(retry.migration?.fingerprint, info.migration?.fingerprint)
    } finally { f.close() }
})

const terraform_binary = process.env.TERRAFORM_BIN || resolve(".cache/tools/terraform", process.platform === "win32" ? "terraform.exe" : "terraform")
test("S3's empty-backend lineage is accepted only after a verified recorded state transfer", async () => {
    const f = fixture(), source = { ...state, resources: [{ mode: "managed", type: "example", name: "one", instances: [{ attributes: { id: "one" } }] }] }
    let remote: typeof source | undefined
    try {
        const original = JSON.stringify(source); writeFileSync(join(f.dir, "terraform.tfstate"), original)
        const request = (async (url: unknown) => String(url).includes("api.cloudflare") ? new Response("{}") : remote ? Response.json(remote) : new Response(null, { status: 404 })) as typeof fetch
        const info = await inspect_state(f.root, config, env, { plan: false, deployed: true }, request)
        await connect_state(info, (args, _env, _capture, directory) => {
            if (args[0] === "init" && directory) remote = { ...source, lineage: "s3-generated-lineage", serial: 0, resources: [] }
            if (args[0] === "state") remote = { ...JSON.parse(readFileSync(args.at(-1)!, "utf8")), lineage: "s3-generated-lineage", serial: 1 }
        }, request)
        assert.equal(remote?.lineage, "s3-generated-lineage")
        assert.deepEqual(remote?.resources, source.resources)
        assert(!existsSync(join(f.dir, "terraform.tfstate")))
        assert(!existsSync(join(f.dir, "jazu_state_migration.json")))
    } finally { f.close() }
})

test("retry after a successful S3 upload verifies its recorded contents without pushing again", async () => {
    const f = fixture(), source = { ...state, resources: [{ type: "example", name: "one" }] }
    let remote: typeof source | undefined
    try {
        writeFileSync(join(f.dir, "terraform.tfstate"), JSON.stringify(source))
        const request = (async (url: unknown) => String(url).includes("api.cloudflare") ? new Response("{}") : remote ? Response.json(remote) : new Response(null, { status: 404 })) as typeof fetch
        const initial = await inspect_state(f.root, config, env, { plan: false, deployed: true }, request)
        await activate_state(initial, request)
        remote = { ...source, lineage: "s3-generated-lineage", serial: 1 }
        const retry = await inspect_state(f.root, config, env, { plan: false, deployed: true }, request)
        assert.equal(retry.mode, "remote")
        assert(retry.completed_migration)
        const commands: string[] = []
        await connect_state(retry, args => { commands.push(args[0]) }, request)
        assert.deepEqual(commands, ["init"])
        assert(!existsSync(join(f.dir, "terraform.tfstate")))
        assert(!existsSync(join(f.dir, "jazu_state_migration.json")))
    } finally { f.close() }
})

test("real Terraform initializes an empty backend workspace and pushes state without an approval prompt", { skip: !existsSync(terraform_binary), timeout: 60000 }, async () => {
    const f = fixture(), original = JSON.stringify(state), remote_file = join(f.root, "remote.tfstate")
    try {
        writeFileSync(join(f.dir, "terraform.tfstate"), original)
        const request = (async (url: unknown) => String(url).includes("api.cloudflare") ? new Response("{}") : existsSync(remote_file) ? new Response(readFileSync(remote_file)) : new Response(null, { status: 404 })) as typeof fetch
        const info = await inspect_state(f.root, config, env, { plan: false, deployed: true }, request)
        const commands: string[][] = []
        await connect_state(info, (args, _env, _capture, directory) => {
            commands.push(args)
            assert(!args.includes("-force") && !args.includes("-force-copy"))
            if (!directory) { assert(!existsSync(join(f.dir, "terraform.tfstate"))); return }
            if (args[0] === "init") writeFileSync(join(directory, "jazu_backend.tf.json"), JSON.stringify({ terraform: { backend: { local: { path: remote_file } } } }))
            const child = spawnSync(terraform_binary, [`-chdir=${directory}`, ...args], { encoding: "utf8", windowsHide: true, timeout: 30000 })
            assert.equal(child.status, 0, child.stderr)
            if (args[0] === "state") assert.equal(readFileSync(args.at(-1)!, "utf8"), original)
        }, request)
        assert.deepEqual(commands.map(args => args[0]), ["init", "state", "init"])
        assert.equal(JSON.parse(readFileSync(remote_file, "utf8")).lineage, state.lineage)
        const parsed = spawnSync(terraform_binary, ["fmt", "-write=false", join(f.dir, "jazu_state_import.tf")], { encoding: "utf8", windowsHide: true })
        assert.equal(parsed.status, 0, parsed.stderr)
        assert(!existsSync(join(f.dir, "jazu_state_migration.json")))
    } finally { f.close() }
})
