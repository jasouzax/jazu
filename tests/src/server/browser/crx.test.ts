import { test } from "node:test"
import assert from "node:assert/strict"
import { crc32 } from "node:zlib"
import { mkdtemp, readFile, readdir, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { crx_archive, unpack_crx } from "../../../../src/server/browser/crx.ts"
import { Extension_Store } from "../../../../src/server/browser/extensions.ts"

// A ZIP with stored (uncompressed) entries, enough for the reader under test
function zip(files: Record<string, string>): Buffer {
    const locals: Buffer[] = [], centrals: Buffer[] = []
    let offset = 0
    for (const [name, text] of Object.entries(files)) {
        const data = Buffer.from(text), nameBuf = Buffer.from(name), crc = crc32(data)
        const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26)
        locals.push(local, nameBuf, data)
        const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42)
        centrals.push(central, nameBuf)
        offset += 30 + nameBuf.length + data.length
    }
    const central = Buffer.concat(centrals), end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16)
    return Buffer.concat([...locals, central, end])
}
const manifest = (version: number, name = "Reader") => JSON.stringify({ manifest_version: version, name, version: "1.0.0" })
function crx3(archive: Buffer, header = Buffer.from("hdr!")): Buffer {
    const prefix = Buffer.alloc(12); prefix.write("Cr24", 0, "latin1"); prefix.writeUInt32LE(3, 4); prefix.writeUInt32LE(header.length, 8)
    return Buffer.concat([prefix, header, archive])
}
function crx2(archive: Buffer): Buffer {
    const key = Buffer.from("KEY"), sig = Buffer.from("SIGNATURE"), prefix = Buffer.alloc(16)
    prefix.write("Cr24", 0, "latin1"); prefix.writeUInt32LE(2, 4); prefix.writeUInt32LE(key.length, 8); prefix.writeUInt32LE(sig.length, 12)
    return Buffer.concat([prefix, key, sig, archive])
}
const dir = () => mkdtemp(path.join(tmpdir(), "jazu-crx-"))

test("CRX3 and CRX2 archives unpack into their folder", async () => {
    const archive = zip({ "manifest.json": manifest(3), "js/background.js": "console.log(1)" })
    const out3 = path.join(await dir(), "v3"), out2 = path.join(await dir(), "v2")
    await unpack_crx(crx3(archive), out3)
    await unpack_crx(crx2(archive), out2)
    assert.equal(await readFile(path.join(out3, "js", "background.js"), "utf8"), "console.log(1)")
    assert.equal(JSON.parse(await readFile(path.join(out2, "manifest.json"), "utf8")).name, "Reader")
})

test("files that are not CRX, or use an unknown version, are refused", () => {
    assert.throws(() => crx_archive(Buffer.from("PK\x03\x04 not a crx file")), /Not a CRX/)
    const unknown = crx3(zip({ "manifest.json": manifest(3) })); unknown.writeUInt32LE(4, 4)
    assert.throws(() => crx_archive(unknown), /Unsupported CRX version 4/)
    const empty = Buffer.alloc(12); empty.write("Cr24", 0, "latin1"); empty.writeUInt32LE(3, 4); empty.writeUInt32LE(100, 8)
    assert.throws(() => crx_archive(empty), /no archive/)
})

test("an archive that tries to write outside its folder is refused", async () => {
    const root = await dir()
    await assert.rejects(unpack_crx(crx3(zip({ "../escape.txt": "x" })), path.join(root, "out")), /Unsafe path in archive|leaves its folder/)
    await assert.rejects(stat(path.join(root, "escape.txt")))
})

test("a packed extension is stored in its directory and loaded again at boot", async () => {
    const base = await dir()
    const store = new Extension_Store(base)
    const record = await store.add_packed(crx3(zip({ "manifest.json": manifest(3, "Packed") })))
    assert.equal(record.name, "Packed")
    assert.ok(record.path.startsWith(path.join(base, "extensions") + path.sep))
    assert.deepEqual(await new Extension_Store(base).enabled_paths(), [record.path])
})

test("a packed extension that is not Manifest V3 is refused and leaves no folder behind", async () => {
    const base = await dir()
    const store = new Extension_Store(base)
    await assert.rejects(store.add_packed(crx3(zip({ "manifest.json": manifest(2) }))), /Only Manifest V3/)
    assert.deepEqual(await store.list(), [])
    const folders = await readdir(path.join(base, "extensions")).catch(() => [])
    assert.deepEqual(folders, [])
})
