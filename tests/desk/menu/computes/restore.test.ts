import { test } from "node:test"
import assert from "node:assert/strict"
import { restore_each } from "../../../../desk/menu/computes/restore.ts"

test("a record that fails to restore does not stop the records after it", async () => {
    const restored: string[] = [], reports: string[] = []
    const failed = await restore_each(
        [{ id: "a", name: "Computer 1" }, { id: "b", name: "Computer 2" }, { id: "c", name: "Host child" }],
        async record => { if (record.id === "b") throw new Error("directory missing"); restored.push(record.id) },
        message => reports.push(message),
    )
    assert.deepEqual(restored, ["a", "c"])
    assert.deepEqual(failed, ["b"])
    assert.deepEqual(reports, ["Could not restore computer Computer 2 (b)"])
})

test("synchronous restores run in order and nothing is reported when all succeed", async () => {
    const order: string[] = []
    const failed = await restore_each([{ id: "x", name: "X" }, { id: "y", name: "Y" }], record => { order.push(record.id) }, () => assert.fail("no report expected"))
    assert.deepEqual(order, ["x", "y"])
    assert.deepEqual(failed, [])
})
