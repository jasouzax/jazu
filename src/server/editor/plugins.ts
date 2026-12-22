/** Owner-only plugin services: private desk runtimes and backend methods. Neither is ever written to the published site. */
import { fork, type ChildProcess } from "node:child_process"
import { fileURLToPath } from "node:url"
import { mkdirSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { build } from "esbuild"
import type { xml_node } from "../../../shared/content/xml.ts"
import { content_file } from "../../../engine/load/resources.ts"
import { sha256 } from "../../../shared/util.ts"
import { plugin_nodes } from "./sources.ts"

type Pending = { resolve(value: unknown): void, reject(error: Error): void, timer: ReturnType<typeof setTimeout> }
type Service = { child: ChildProcess, digest: string, pending: Map<number, Pending> }
const reply_limit = 16 * 1024 * 1024

export class Plugin_Services {
    root: string
    timeout: number
    private services = new Map<string, Service>()
    private next = 0
    constructor(root: string, timeout = 15000) { this.root = root; this.timeout = timeout }
    private node(id: unknown): xml_node {
        const found = plugin_nodes(this.root).find(node => node.attrs.id === id)
        if (!found) throw new Error("Unknown plugin")
        return found
    }
    private source(node: xml_node, name: "client" | "server"): string {
        const file = node.attrs[name] ? content_file(join(this.root, "content"), node.attrs[name], node.file) : null
        if (!file) throw new Error(`Plugin ${node.attrs.id} has no ${name}`)
        return file
    }
    /** Public plugins ship their client with the site; only private ones are listed here. */
    list(): { id: string, name: string, client: boolean }[] {
        return plugin_nodes(this.root).filter(node => node.attrs.private === "true").map(node => ({ id: node.attrs.id, name: node.attrs.name || node.attrs.id, client: !!node.attrs.client }))
    }
    async client(id: unknown): Promise<{ code: string }> {
        const node = this.node(id)
        if (node.attrs.private !== "true") throw new Error("Public plugin scripts are part of the published site")
        const result = await build({ entryPoints: [this.source(node, "client")], bundle: true, write: false, format: "iife", globalName: "jazu_plugin", platform: "browser", target: "es2020", logLevel: "silent" })
        return { code: result.outputFiles[0].text }
    }
    private async start(node: xml_node): Promise<Service> {
        const id = node.attrs.id
        const result = await build({ entryPoints: [this.source(node, "server")], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent", banner: { js: "import{createRequire as __jazu_require}from'node:module';const require=__jazu_require(import.meta.url);" } })
        const code = result.outputFiles[0].text, digest = sha256(code), running = this.services.get(id)
        if (running?.digest === digest && running.child.connected) return running
        if (running) this.stop(id)
        const directory = join(this.root, ".server", "plugins", ".build"), bundle = join(directory, `${id}-${digest.slice(0, 24)}.mjs`)
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        if (!existsSync(bundle)) writeFileSync(bundle, code, { mode: 0o600 })
        // Plugins get an ordinary environment, not the node's signing secrets or cloud tokens.
        const env = Object.fromEntries(["PATH", "HOME", "USERPROFILE", "SystemRoot", "TEMP", "TMP", "TMPDIR", "LANG", "ELECTRON_RUN_AS_NODE"].flatMap(name => process.env[name] ? [[name, process.env[name]!]] : []))
        if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = "1"
        const child = fork(fileURLToPath(new URL("./plugin_child.ts", import.meta.url)), [bundle], { env, stdio: ["ignore", "inherit", "inherit", "ipc"] })
        const service: Service = { child, digest, pending: new Map() }
        const fail = (message: string) => {
            for (const item of service.pending.values()) { clearTimeout(item.timer); item.reject(new Error(message)) }
            service.pending.clear()
            if (this.services.get(id) === service) this.services.delete(id)
        }
        child.on("message", (message: { id: number, result?: unknown, error?: string }) => {
            const item = service.pending.get(message.id)
            if (!item) return
            clearTimeout(item.timer); service.pending.delete(message.id)
            if (message.error !== undefined) item.reject(new Error(message.error))
            else if (JSON.stringify(message.result).length > reply_limit) item.reject(new Error("Plugin reply is too large; return it in pieces"))
            else item.resolve(message.result)
            if (!service.pending.size) { child.unref(); child.channel?.unref() }
        })
        child.on("error", error => fail(`Plugin service failed: ${error.message}`))
        child.on("exit", () => fail("Plugin service stopped"))
        this.services.set(id, service)
        return service
    }
    async call(id: unknown, method: unknown, params: unknown, user: string, uploads: Record<string, string> = {}): Promise<unknown> {
        const node = this.node(id)
        if (typeof method !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(method)) throw new Error("Invalid plugin method")
        const service = await this.start(node), request = ++this.next
        const data = join(this.root, ".server", "plugins", node.attrs.id)
        mkdirSync(data, { recursive: true, mode: 0o700 })
        service.child.ref(); service.child.channel?.ref()
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => { service.pending.delete(request); this.stop(node.attrs.id); reject(new Error("Plugin service timed out")) }, this.timeout)
            service.pending.set(request, { resolve, reject, timer })
            service.child.send({ id: request, method, params, context: { plugin: node.attrs.id, data, user, uploads } }, error => { if (error) { clearTimeout(timer); service.pending.delete(request); reject(error) } })
        })
    }
    stop(id: string): void {
        const service = this.services.get(id)
        this.services.delete(id)
        service?.child.kill()
    }
    close(): void { for (const id of [...this.services.keys()]) this.stop(id) }
}
