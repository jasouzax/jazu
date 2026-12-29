import { test } from "node:test"
import assert from "node:assert/strict"
import { archive_members } from "../../desk/window/archive.ts"
import { zip_blob } from "../../desk/window/folder/files.ts"
import { deflateRawSync } from "node:zlib"
test("archive inspection lists and validates stored ZIP members without extracting paths", async () => {
    const bytes = new Uint8Array(await zip_blob([{ name: "../hello.txt", data: new TextEncoder().encode("hello") }]).arrayBuffer())
    const members = archive_members(bytes, true)
    assert.equal(members[0].name, "../hello.txt")
    assert.equal(await (await members[0].read()).text(), "hello")
    bytes[30 + "../hello.txt".length] ^= 1
    await assert.rejects(members[0].read(), /checksum/)
    assert.throws(() => archive_members(bytes.subarray(0, 5), true), /directory/)
})
test("archive inspection validates TAR headers and decodes deflated ZIP members", async () => {
    const data = new TextEncoder().encode("hello"), archive = new Uint8Array(2048)
    archive.set(new TextEncoder().encode("hello.txt"))
    archive.set(new TextEncoder().encode("00000000005\0"), 124)
    archive.fill(32, 148, 156); archive[156] = 48
    const checksum = archive.subarray(0, 512).reduce((sum, byte) => sum + byte, 0)
    archive.set(new TextEncoder().encode(checksum.toString(8).padStart(6, "0") + "\0 "), 148); archive.set(data, 512)
    assert.equal(await (await archive_members(archive, false)[0].read()).text(), "hello")
    archive[0] ^= 1; assert.throws(() => archive_members(archive, false), /checksum/)
    const stored = new Uint8Array(await zip_blob([{ name: "a", data }]).arrayBuffer()), packed = deflateRawSync(data)
    const bytes = new Uint8Array(stored.length + packed.length - data.length)
    bytes.set(stored.subarray(0, 31)); bytes.set(packed, 31); bytes.set(stored.subarray(36), 31 + packed.length)
    const view = new DataView(bytes.buffer), central = 31 + packed.length, end = bytes.length - 22
    view.setUint16(8, 8, true); view.setUint32(18, packed.length, true)
    view.setUint16(central + 10, 8, true); view.setUint32(central + 20, packed.length, true); view.setUint32(end + 16, central, true)
    assert.equal(await (await archive_members(bytes, true)[0].read()).text(), "hello")
})
