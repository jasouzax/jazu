import { test } from "node:test"
import assert from "node:assert/strict"
import { static_object } from "../../../cloud/router/assets.ts"
import type { worker_env } from "../../../cloud/router/index.ts"
import { mutable_asset_paths } from "../../../shared/http/assets.ts"
import { asset_content_type } from "../../../shared/http/assets.ts"
import { mime_table } from "../../../shared/mime.ts"
import { serve } from "../../../src/action/serve/http.ts"
import { stage_pages } from "../../../src/action/cloud/publish.ts"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { once } from "node:events"

function environment(body = true, range = false): worker_env {
    return { DOMAIN: "example.com", ASSETS: { get: async () => ({
        body: body ? new Response("public bytes").body : null, size: 12, httpEtag: '"version"',
        writeHttpMetadata(headers: Headers) { headers.set("cache-control", "public, max-age=31536000, immutable") },
        ...(range ? { range: { offset: 0, length: 3 } } : {}),
    }) } } as unknown as worker_env
}

test("R2 revalidates catalog bodies and conditional replies despite stored immutable metadata", async () => {
    for (const path of mutable_asset_paths) {
        const response = await static_object(new Request(`https://example.com${path}`), environment(), path.slice(1))
        assert.equal(response?.status, 200); assert.equal(response.headers.get("cache-control"), "no-cache")
        assert.equal(response.headers.get("content-type"), path.endsWith(".js") ? "text/javascript" : "application/json", path)
        const conditional = await static_object(new Request(`https://example.com${path}`, { headers: { "if-none-match": '"version"' } }), environment(false), path.slice(1))
        assert.equal(conditional?.status, 304); assert.equal(conditional.headers.get("cache-control"), "no-cache")
        assert.equal(conditional.headers.get("etag"), '"version"')
    }
})

test("fingerprinted assets retain immutable caching, HEAD and byte ranges", async () => {
    const path = "assets/runtime/0123456789abcdef.js"
    const head = await static_object(new Request(`https://example.com/${path}`, { method: "HEAD" }), environment(), path)
    assert.equal(await head?.text(), ""); assert.match(head!.headers.get("cache-control")!, /immutable/)
    const partial = await static_object(new Request(`https://example.com/${path}`, { headers: { range: "bytes=0-2" } }), environment(true, true), path)
    assert.equal(partial?.status, 206); assert.equal(partial.headers.get("content-range"), "bytes 0-2/12")
    assert.match(partial.headers.get("cache-control")!, /immutable/)
})

test("static HTTP, publication and R2 use the shared registry with explicit transport rules", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-mime-")), out = join(root, "dist")
    mkdirSync(join(out, "assets/media"), { recursive: true })
    const pairs = mime_table.flatMap(info => info.extensions.filter(extension => !extension.includes(".")).map(extension => [extension, info.mime] as const))
    for (const [extension] of pairs) writeFileSync(join(out, "assets/media", `sample.${extension}`), "synthetic payload")
    writeFileSync(join(out, ".jazu_output.json"), JSON.stringify(pairs.map(([extension]) => `assets/media/sample.${extension}`)))
    const server = serve(out, 0)
    try {
        await once(server, "listening")
        const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
        const staged = stage_pages(root, out, 1)
        for (const [extension, mime] of pairs) {
            const path = `assets/media/sample.${extension}`
            const expected = ["text/html", "text/plain", "text/markdown"].includes(mime) ? `${mime}; charset=utf-8` : mime
            const local = await fetch(`${origin}/${path}`, { method: "HEAD" })
            assert.equal(local.headers.get("content-type"), expected, extension)
            assert.equal(staged.uploads.find(upload => upload.key === path)?.content_type, expected, extension)
            const object = await static_object(new Request(`${origin}/${path}`, { method: "HEAD" }), environment(), path)
            assert.equal(object?.headers.get("content-type"), expected, extension)
        }
        assert.equal(asset_content_type("task.auto.js?version=1"), "text/javascript")
        assert.equal(asset_content_type("unknown.extension", "application/custom"), "application/custom")
        assert.equal(asset_content_type("no-suffix"), "application/octet-stream")
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); rmSync(root, { recursive: true, force: true }) }
})
