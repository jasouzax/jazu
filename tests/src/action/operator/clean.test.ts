/* Cleanup discovers only marked build outputs and validates boundaries before deleting anything. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { clean_command } from "../../../../src/action/operator/clean.ts"

test("clean removes all marked dist outputs by default and preserves unmarked folders", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-clean-"))
    try {
        for (const name of ["dist", "dist-review", "dist-cloud", "dist-owner", ".cache"]) mkdirSync(join(root, name))
        for (const name of ["dist", "dist-review", "dist-cloud"]) writeFileSync(join(root, name, ".jazu_output.json"), "[]")
        await clean_command(root, { out: "dist-review" })
        assert(!existsSync(join(root, "dist-review"))); assert(existsSync(join(root, "dist-cloud"))); assert(existsSync(join(root, "dist")))
        await clean_command(root, {})
        for (const name of ["dist", "dist-cloud", ".cache"]) assert(!existsSync(join(root, name)), name)
        assert(existsSync(join(root, "dist-owner")))
    } finally { rmSync(root, { recursive: true, force: true }) }
})

test("an escaping cache junction aborts clean before any output is deleted", async () => {
    const root = mkdtempSync(join(tmpdir(), "jazu-clean-link-")), outside = mkdtempSync(join(tmpdir(), "jazu-clean-outside-"))
    try {
        mkdirSync(join(root, "dist")); writeFileSync(join(root, "dist/.jazu_output.json"), "[]")
        writeFileSync(join(outside, "keep"), "owner data")
        symlinkSync(outside, join(root, ".cache"), process.platform === "win32" ? "junction" : "dir")
        await assert.rejects(clean_command(root, {}), /junction escapes/)
        assert(existsSync(join(root, "dist/.jazu_output.json"))); assert(existsSync(join(outside, "keep")))
    } finally { rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }) }
})
