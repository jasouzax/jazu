/* Declarative imports reconcile partial applies under Terraform's normal state lock. */
import type { Cloud_Inventory } from "./discover.ts"
export function reconciliation_imports(inventory: Cloud_Inventory, state: { resources?: { mode?: string, type: string, name: string, module?: string, instances?: { index_key?: string | number, attributes?: { id?: string } }[] }[] }): string {
    const current = new Map<string, string>()
    for (const resource of state.resources ?? []) if (resource.mode === "managed") for (const instance of resource.instances ?? []) {
        const address = (resource.module ? resource.module + "." : "") + resource.type + "." + resource.name + (instance.index_key === undefined ? "" : "[" + JSON.stringify(instance.index_key) + "]")
        current.set(address, instance.attributes?.id ?? "")
    }
    return inventory.imports.flatMap(item => {
        const id = current.get(item.address)
        if (id !== undefined) {
            if (![item.id, item.state_id, item.id.split("/").at(-1)].includes(id)) throw Error("Existing state maps " + item.address + " to another resource; reconciliation stopped")
            return []
        }
        if (!/^[a-zA-Z0-9_.]+(?:\[(?:[0-9]+|"[^"\r\n]+")\])?$/.test(item.address)) throw Error("Invalid reconciliation address")
        return ["import {\n  to = " + item.address + "\n  id = " + JSON.stringify(item.id) + "\n}\n"]
    }).join("\n")
}

export function assert_safe_enrollment(plan: { resource_changes?: { address?: string, change: { actions: string[] } }[] }): void {
    const destructive = plan.resource_changes?.find(item => item.change.actions.includes("delete"))
    if (destructive) throw Error("Node enrollment proposed deleting or replacing " + (destructive.address ?? "existing infrastructure") + "; inspect cloud plan before continuing")
}
