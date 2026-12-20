/* Inventory uses signed, bounded probes and never treats a failed request as proof of a stopped service. */
import { hostname } from "node:os"
import { existsSync, realpathSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parseEnv } from "node:util"
import { sign_origin } from "../../../shared/sign.ts"
import { node_origin, type Node_Config } from "../../../shared/nodes.ts"
import type { site_config } from "../../../shared/config.ts"
import type { flags } from "../../cli/config.ts"
import { roles } from "../../server/role.ts"
import { access_value } from "./access.ts"
import { manage_command } from "./manage.ts"
import { log_lines, redact_log } from "./control.ts"
import type { Managed_Status } from "./update.ts"
export type Node_State = "ready" | "starting" | "degraded" | "running" | "stopped" | "unreachable" | "unverified" | "unconfigured"
export type Node_Report = {
    id: string, state: Node_State, configured_roles: string[], reported_roles: string[] | null,
    services: { name: string, configured: boolean, state: "running" | "starting" | "stopped" | "inactive" | "unknown" }[],
    process_active: boolean | null, ready: boolean | null, commit: string | null, installed_version: string | null,
    method: string | null, controller: string | null, origin: string, local: boolean, manageable: boolean, detail: string
}
export type Observe_Dependencies = { request?: typeof fetch, manage?: typeof manage_command, local?: (node: Node_Config, root: string) => boolean, timeout_ms?: number }
export function local_node(node: Node_Config, root: string): boolean {
    const d = node.deployment
    if (!d || d.platform === "win32" && process.platform !== "win32") return false
    try { return realpathSync(d.site_directory ?? d.directory) === realpathSync(root) } catch { return false }
}
export function plain_text(text: string): string { return text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "") }
export async function inspect_node(root: string, config: Pick<site_config, "base_url">, node: Node_Config, inspect = false, deps: Observe_Dependencies = {}): Promise<Node_Report> {
    const local = (deps.local ?? local_node)(node, root), d = node.deployment
    const manageable = !!d && (d.platform === "win32" ? local : local || !!access_value(node.id))
    const report: Node_Report = { id: node.id, state: d ? "unreachable" : "unconfigured", configured_roles: [...node.roles], reported_roles: null, services: [], process_active: null, ready: null, commit: null, installed_version: null, method: d?.method ?? null, controller: d?.service ?? d?.container ?? null, origin: node_origin(config.base_url, node.id), local, manageable, detail: d ? "" : "No managed installation configured" }
    let environment = process.env
    if (local && d?.platform === "win32") {
        const file = join(d.site_directory!, ".server", "nodes", node.id, "node.env")
        if (existsSync(file)) environment = { ...process.env, ...parseEnv(readFileSync(file, "utf8")) }
    }
    if (d || node.roles.length) {
        const url = local && d?.health_url ? d.health_url : report.origin + "/health"
        if ((environment.ORIGIN_HMAC_SECRET ?? "").length < 32) { report.state = "unverified"; report.detail = "Origin signing key unavailable" }
        else {
            try {
                const headers = await sign_origin(new Request(url), environment.ORIGIN_HMAC_SECRET!, "node-management")
                if (!local) {
                    if (environment.ACCESS_CLIENT_ID) headers.set("CF-Access-Client-Id", environment.ACCESS_CLIENT_ID)
                    if (environment.ACCESS_CLIENT_SECRET) headers.set("CF-Access-Client-Secret", environment.ACCESS_CLIENT_SECRET)
                }
                const response = await (deps.request ?? fetch)(url, { headers, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(deps.timeout_ms ?? 3000) })
                if (response.status === 401 || response.status === 403) { report.state = "unverified"; report.detail = "Origin denied access (" + response.status + ")"; await response.body?.cancel() }
                else if (!response.ok) { report.detail = "Origin returned HTTP " + response.status; await response.body?.cancel() }
                else {
                    report.state = "unverified"; report.detail = "Invalid health response"
                    const reader = response.body?.getReader(); let text = "", length = 0
                    if (!reader) throw Error("Empty health response")
                    const decoder = new TextDecoder()
                    try { for (;;) { const part = await reader.read(); if (part.done) break; length += part.value.length; if (length > 16384) throw Error("Oversized health response"); text += decoder.decode(part.value,{stream:true}) }; text += decoder.decode() } finally { await reader.cancel() }
                    const health = JSON.parse(text) as { id?: string, ready?: boolean, roles?: unknown, commit?: string }
                    if (health.id !== node.id || typeof health.ready !== "boolean" || !Array.isArray(health.roles) || health.roles.length > roles.length || !health.roles.every(name => typeof name === "string" && roles.some(role => role.name === name))) { report.state = "unverified"; report.detail = "Node identity or status could not be verified" }
                    else {
                        report.reported_roles = [...new Set(health.roles)] as string[]; report.ready = health.ready
                        report.commit = typeof health.commit === "string" && /^[a-f0-9]{40,64}$/.test(health.commit) ? health.commit : null
                        const same = JSON.stringify([...report.reported_roles].sort()) === JSON.stringify([...node.roles].sort())
                        report.state = !health.ready ? "starting" : same ? "ready" : "degraded"
                        report.detail = same ? "" : "Reported services differ from configuration"
                    }
                }
            } catch { if (report.state !== "unverified") { report.state = "unreachable"; report.detail = "Origin unreachable or probe timed out" } }
        }
    }
    if (manageable && (local || inspect)) {
        try {
            const status = await (deps.manage ?? manage_command)([node], node.id, "status", !local)
            report.process_active = status.active_known===false?null:status.active; report.installed_version = status.version
            if (!report.reported_roles && report.process_active!==null) { report.state = status.active ? "running" : "stopped"; report.detail = status.active ? "Service process active; readiness not verified" : "Service process stopped" }
            if(status.active_known===false)report.detail=[report.detail,"Service controller state unknown"].filter(Boolean).join("; ")
        } catch { report.detail = [report.detail,"Service controller unavailable"].filter(Boolean).join("; ") }
    }
    const names = [...new Set([...node.roles, ...report.reported_roles ?? []])]
    report.services = names.map(name => ({ name, configured: node.roles.includes(name), state: report.reported_roles?.includes(name) ? report.ready ? "running" : "starting" : report.reported_roles ? "inactive" : report.process_active === false ? "stopped" : "unknown" }))
    return report
}
export async function inspect_nodes(root: string, config: Pick<site_config, "base_url" | "servers">, inspect = false, deps: Observe_Dependencies = {}): Promise<Node_Report[]> {
    const result: Node_Report[] = new Array(config.servers.length); let next = 0
    await Promise.all(Array.from({length: Math.min(4, config.servers.length)}, async () => { for (;;) { const index = next++; if (index >= result.length) return; try { result[index] = await inspect_node(root, config, config.servers[index], inspect, deps) } catch { const node = config.servers[index]; result[index] = {id:node.id,state:"unverified",configured_roles:[...node.roles],reported_roles:null,services:node.roles.map(name=>({name,configured:true,state:"unknown"})),process_active:null,ready:null,commit:null,installed_version:null,method:node.deployment?.method??null,controller:null,origin:node_origin(config.base_url,node.id),local:false,manageable:false,detail:"Node inspection unavailable"} } } }))
    return result
}
export function node_table(rows: Node_Report[]): string {
    if (!rows.length) return "No nodes configured. Add one with node new NAME."
    const cells = [["NODE", "STATE", "SERVICES", "INSTALL", "CONTROL"], ...rows.map(node => [node.id, node.state, node.services.map(service => service.name + ":" + service.state).join(", ") || "none", node.method ?? "unconfigured", node.manageable ? node.local ? "local" : "SSH" : "unavailable"])].map(row=>row.map(plain_text))
    const widths = cells[0].map((_, column) => Math.max(...cells.map(row => row[column].length)))
    return cells.map(row => row.map((cell, index) => plain_text(cell).padEnd(widths[index])).join("  ").trimEnd()).join("\n")
}
export async function observe_command(root: string, flags: flags, config: site_config, requested: string[], deps: Observe_Dependencies = {}): Promise<void> {
    const operation = requested[0]
    if (operation === "list") {
        const role = flags.role ? String(flags.role) : undefined
        if (role && !roles.some(item=>item.name===role)) throw Error("Unknown node service for --role")
        const selected = role ? {...config,servers:config.servers.filter(node=>node.roles.includes(role))} : config
        const rows = await inspect_nodes(root, selected, Boolean(flags.inspect), deps); console.log(flags.json ? JSON.stringify(rows,null,2) : node_table(rows)); return }
    if (flags.role) throw Error("Role filtering is supported only by node list; service controls apply to the whole node")
    const id = flags.node_selected ? String(flags.node_target) : process.env.JAZU_NODE_ID ?? config.servers.find(node => local_node(node, root))?.id ?? hostname().toLowerCase()
    const node = config.servers.find(node => node.id === id)
    if (!node) throw Error("Node is not configured; use node list to see available names")
    if(operation==="access"||operation==="users")return (await import("./policy.ts")).policy_command(node,flags,operation==="users")
    if (operation === "status") {
        const report = await inspect_node(root, config, node, true, deps)
        console.log(flags.json ? JSON.stringify(report,null,2) : plain_text(node_table([report]) + "\nOrigin: " + report.origin + "\nController: " + (report.controller ?? "unconfigured") + "\nProcess: " + (report.process_active === null ? "unknown" : report.process_active ? "active" : "stopped") + "\nInstalled version: " + (report.installed_version ?? "unknown") + "\nRunning commit: " + (report.commit ?? "unverified") + (report.detail ? "\n" + report.detail : ""))); return
    }
    const local = (deps.local ?? local_node)(node, root)
    const result: Managed_Status = await (deps.manage ?? manage_command)(config.servers, node.id, operation as "start" | "stop" | "restart" | "logs", !local, [], false, operation === "logs" ? log_lines(flags.lines) : undefined)
    if (operation === "logs") { console.log(flags.json ? JSON.stringify({id:node.id,log:redact_log(result.logs ?? "",process.env)},null,2) : plain_text(redact_log(result.logs ?? "",process.env))); return }
    const report = await inspect_node(root, config, node, true, deps)
    console.log(flags.json ? JSON.stringify(report,null,2) : node_table([report]) + (report.detail ? "\n" + report.detail : ""))
}
