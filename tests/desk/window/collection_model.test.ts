import { test } from "node:test"
import assert from "node:assert/strict"
import { append_entries, delete_entries, edited_entries, rename_entry, seed_entries, type Collection_Entry, type Collection_Files } from "../../../desk/window/collection/model.ts"

const entry = (id: string, name: string, folder = false): Collection_Entry => ({ id, name, mime: folder ? "inode/directory" : "image/jpeg", file: new Blob([id]) })

test("real project entries displace only untouched presets and invalid imports remain atomic", () => {
    const files: Collection_Files = {}, starter = entry("starter", "main.py"), actual = entry("actual", "main.py")
    seed_entries(files, starter)
    const before = files.uploads
    assert.throws(() => append_entries(files, before!, [entry("invalid", "../main.py")], { replace_starter: true }), /files_bad_name/)
    assert.equal(files.uploads, before)
    append_entries(files, files.uploads!, [], { replace_starter: true })
    assert.equal(files.uploads![0], starter)
    append_entries(files, files.uploads!, [actual], { replace_starter: true })
    assert.deepEqual(files.uploads!.map(entry => entry.name), ["main.py"])
    assert.equal(files.uploads![0].file, actual.file)
    const modified: Collection_Files = {}
    seed_entries(modified, starter)
    modified.uploads = [{ ...starter, file: new Blob(["edited source"]) }]
    append_entries(modified, modified.uploads, [actual], { replace_starter: true })
    assert.equal(modified.uploads.length, 2)
    assert.equal(modified.uploads[0].name, "main.py")
    const unmarked: Collection_Files = { uploads: [starter] }
    append_entries(unmarked, unmarked.uploads!, [actual], { replace_starter: true })
    assert.equal(unmarked.uploads!.length, 2)
})

test("output renames and deletions survive regenerated outputs without changing their inputs", () => {
    const originals = [entry("a", "a.jpg"), entry("b", "b.jpg")], files: Collection_Files = {}
    rename_entry(files, originals, originals[0], "renamed.jpg")
    delete_entries(files, originals, new Set(["b"]))
    const regenerated = originals.map(source => ({ ...source, file: new Blob(["new bytes"]) }))
    assert.deepEqual(edited_entries(files, regenerated).map(entry => entry.name), ["renamed.jpg"])
    assert.deepEqual(originals.map(entry => entry.name), ["a.jpg", "b.jpg"])
    assert.equal(edited_entries(files, regenerated)[0].file, regenerated[0].file)
})

test("renaming and deleting input folders includes their descendants", () => {
    const folder = entry("dir", "images", true), child = entry("a", "images/a.jpg"), files = { uploads: [folder, child, entry("b", "b.jpg")] }
    rename_entry(files, files.uploads, folder, "renamed")
    assert.deepEqual(files.uploads.map(entry => entry.name), ["renamed", "renamed/a.jpg", "b.jpg"])
    delete_entries(files, files.uploads, new Set(["dir"]))
    assert.deepEqual(files.uploads.map(entry => entry.name), ["b.jpg"])
})

test("output folder aliases and deletions also cover newly produced children", () => {
    const folder = entry("dir", "images", true), files: Collection_Files = {}
    rename_entry(files, [folder], folder, "renamed")
    const fresh = [folder, entry("new", "images/new.jpg")]
    assert.deepEqual(edited_entries(files, fresh).map(entry => entry.name), ["renamed", "renamed/new.jpg"])
    delete_entries(files, edited_entries(files, fresh), new Set(["dir"]))
    assert.deepEqual(edited_entries(files, [...fresh, entry("later", "images/later.jpg")]), [])
})

test("pasting a folder resolves duplicate names and preserves its file hierarchy", () => {
    const files: Collection_Files = { uploads: [entry("existing", "images", true)] }
    append_entries(files, files.uploads!, [entry("folder", "images", true), entry("a", "images/a.jpg")])
    assert.deepEqual(files.uploads!.map(entry => entry.name), ["images", "images (1)", "images (1)/a.jpg"])
    assert.notEqual(files.uploads![1].id, "folder")
    const before = files.uploads
    assert.throws(() => append_entries(files, before!, [entry("invalid", "../escape.jpg")]), /files_bad_name/)
    assert.equal(files.uploads, before)
})

test("renaming rejects collisions and invalid names before mutating the collection", () => {
    const a = entry("a", "a.jpg"), files = { uploads: [a, entry("b", "b.jpg")] }
    assert.throws(() => rename_entry(files, files.uploads, a, "b.jpg"), /files_exists/)
    assert.throws(() => rename_entry(files, files.uploads, a, "../a.jpg"), /files_bad_name/)
    assert.equal(files.uploads[0], a)
})

test("new output bytes cannot overwrite an extra file or folder with the same name", () => {
    const files: Collection_Files = { collection_extra: [entry("extra", "images", true), entry("extra-file", "one.jpg")] }
    const ready = edited_entries(files, [entry("folder", "images", true), entry("nested", "images/one.jpg"), entry("output", "one.jpg")])
    assert.deepEqual(ready.map(entry => entry.name), ["images (1)", "images (1)/one.jpg", "one (1).jpg", "images", "one.jpg"])
})
