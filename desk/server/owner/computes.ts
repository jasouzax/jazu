/* Declared personal servers appear independently; each handle stays pinned to its node. */
import type { dir_handle } from "../../fs/opfs.ts"
import { node_id } from "../../../shared/protocol/nodes.ts"
type Node = { id: string, roles?: string[], access?: "read"|"write"|"control" }
type Register = (id: string, name: string, handle: dir_handle, sessions?: boolean, readonly?: boolean) => () => void
export class Server_Computes {
    readonly #entries = new Map<string, { name: string, sessions?: boolean, readonly?:boolean, release: () => void }>()
    #declared = false
    #closed = false
    constructor(private register: Register, private directory: (id: string,readonly?:boolean) => dir_handle) {}
    legacy(handle: dir_handle): void {
        if (!this.#closed && !this.#declared && !this.#entries.has("personal-server")) this.#entries.set("personal-server", { name: "Personal Server", release: this.register("personal-server", "Personal Server", handle) })
    }
    update(nodes: Node[]): void {
        if (this.#closed) return
        this.#declared = true
        const declared = new Map(nodes.filter(node => node_id(node.id)).map(node => [`server-${node.id}`, node]))
        for (const [id, entry] of this.#entries) if (!declared.has(id)) { entry.release(); this.#entries.delete(id) }
        for (const [id, node] of declared) {
            const name = node.id, existing = this.#entries.get(id), readonly=node.access==="read", sessions = (node.access===undefined||node.access==="control")&&(!node.roles || node.roles.some(role => ["api", "browser"].includes(role)))
            if (existing?.name === name && existing.sessions === sessions&&existing.readonly===readonly) continue
            existing?.release()
            this.#entries.set(id, { name, sessions, readonly, release: this.register(id, name, this.directory(node.id,readonly), sessions,readonly) })
        }
    }
    close(): void { this.#closed = true; for (const entry of this.#entries.values()) entry.release(); this.#entries.clear() }
}
