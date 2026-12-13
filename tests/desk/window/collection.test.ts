import { test } from "node:test"
import assert from "node:assert/strict"
import { validate_snapshot, type Desktop_Snapshot } from "../../../desk/menu/windows/model.ts"

function snapshot(files: Blob[]): Desktop_Snapshot {
    return {
        cwd: "/home/user",
        layout: { rows: [[1]], columns: [1], heights: [1], focused: 1, maximized: null, custom: false },
        windows: [{
            id: 1, parent: null, name: "one.png", mime: "image/png", mode: "view", icon: "", path: "",
            file: files[0], draft: null, dirty: false, hidden: false, minimized: false, folder_view: true,
            uploads: files.map((file, index) => ({ file, name: `${index}.png`, mime: "image/png" })), collection_index: null,
            picks: { own: false, mime: false, mode: false }, audio: { enabled: true, volume: 1 },
        }],
    }
}

test("saved collections count every uploaded blob against the desktop storage limit", () => {
    const file = new Blob([new Uint8Array(33 * 1024 * 1024)])
    // The selected file and repeated entries share the same blob, so count it once.
    assert.doesNotThrow(() => validate_snapshot(snapshot([file, file])))
    assert.throws(() => validate_snapshot(snapshot([file, new Blob([file])])), /storage limit/)
})

test("saved collections reject malformed blobs and invalid selections", () => {
    const value = snapshot([new Blob(["image"])])
    value.windows[0].collection_index = -1
    assert.throws(() => validate_snapshot(value), /collection selection/)
    value.windows[0].collection_index = null
    ;(value.windows[0].uploads![0] as any).file = "missing"
    assert.throws(() => validate_snapshot(value), /collection entry/)
})

test("saved collection edit and directory paths stay inside the virtual folder", () => {
    const value = snapshot([new Blob(["image"])])
    value.windows[0].collection_edits = { image: { name: "renamed/image.png" } }
    assert.doesNotThrow(() => validate_snapshot(value))
    value.windows[0].collection_edits.image.name = "../escape.png"
    assert.throws(() => validate_snapshot(value), /collection edits/)
    value.windows[0].collection_edits = undefined
    value.windows[0].collection_directory = "/absolute"
    assert.throws(() => validate_snapshot(value), /collection directory/)
})
