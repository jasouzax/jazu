/* Service controls operate installed processes only: no source, role, startup or cloud mutations. */
import { openSync, readSync, closeSync, fstatSync, readFileSync, existsSync } from "node:fs"
import { parseEnv } from "node:util"
import { join } from "node:path"
import type { Node_Config } from "../../../shared/nodes.ts"
import type { Command } from "./update.ts"
import { service_operation, service_state } from "./service_manager.ts"
export type Node_Control = "start" | "stop" | "restart"
export function log_lines(value: unknown = 80): number {
    const count = Number(value)
    if (!Number.isInteger(count) || count < 1 || count > 1000) throw Error("Log lines must be an integer from 1 to 1000")
    return count
}
function tail_bytes(text:string):string {return Buffer.byteLength(text)>1024*1024?Buffer.from(text).subarray(-1024*1024).toString("utf8"):text}
export function bounded_log(text: string, count: number): string { return tail_bytes(text).trimEnd().split(/\r?\n/).slice(-log_lines(count)).join("\n") }
export function read_log(file: string, count = 80): string {
    log_lines(count)
    const fd = openSync(file, "r")
    try {
        const stat = fstatSync(fd)
        if (!stat.isFile()) throw Error("The node log must be a regular file")
        const start = Math.max(0, stat.size - 1024 * 1024), bytes = Buffer.alloc(Math.min(stat.size, 1024 * 1024))
        const length = readSync(fd, bytes, 0, bytes.length, start)
        let text = bytes.subarray(0, length).toString("utf8")
        if (start) text = text.slice(text.indexOf("\n") + 1)
        return bounded_log(text, count)
    } finally { closeSync(fd) }
}
export async function controller_state(node: Node_Config, run: Command, cwd: string): Promise<boolean|null> {
    if(node.deployment!.method!=="container")return service_state(node.deployment!,run,cwd)
    try {
        const output=(await run("docker",["inspect","--format","{{.State.Running}}",node.deployment!.container!],cwd)).trim()
        return output==="true"?true:output==="false"?false:null
    } catch {return null}
}
export async function control_host(node: Node_Config, operation: Node_Control, run: Command, cwd: string): Promise<void> {
    const d = node.deployment!
    const active = () => controller_state(node,run,cwd)
    if (operation === "start" && await active()) return
    if (d.method === "container") await run("docker", operation === "stop" ? ["stop", "--time", "30", d.container!] : [operation, d.container!], cwd)
    else await service_operation(d, operation, run, cwd)
    for (let attempt = 0; attempt < 20; attempt++) {
        if (await active() === (operation !== "stop")) return
        await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw Error("The node did not confirm the requested service state")
}
export function redact_log(text: string, environment: NodeJS.ProcessEnv): string {
    for (const [key,value] of Object.entries(environment)) if (value && value.length >= 4 && /SECRET|TOKEN|PASSWORD|PRIVATE_KEY|SERVER_SSH|ACCESS_CLIENT/.test(key)) text = text.split(value).join("[redacted]")
    return text
}
export function node_log_environment(node: Node_Config): NodeJS.ProcessEnv {
    const d = node.deployment!, files = d.platform === "win32" ? [join(d.site_directory!,".server","nodes",node.id,"node.env")] : d.env_files ?? (d.env_file ? [d.env_file] : [join(d.directory,".env")])
    return Object.assign({},process.env,...files.filter(existsSync).map(file=>parseEnv(readFileSync(file,"utf8"))))
}
export async function host_logs(node: Node_Config, count: number, run: Command, cwd: string): Promise<string> {
    const d = node.deployment!; log_lines(count)
    if (d.method === "container") return redact_log(bounded_log(await run("docker", ["logs", "--tail", String(count), d.container!], cwd), count),node_log_environment(node))
    if (d.init && d.init !== "systemd") throw Error("This init system has no configured node log; inspect its service logger on the host")
    const args = [...(d.service_scope === "user" ? ["--user"] : []), "--no-pager", "--output=cat", "-n", String(count), "-u", d.service!]
    const output = process.getuid?.() !== 0 && d.service_scope !== "user" ? await run("sudo", ["-n", "journalctl", ...args], cwd) : await run("journalctl", args, cwd)
    return redact_log(bounded_log(output, count),node_log_environment(node))
}

export function management_command(timeout_ms=10000):Command {
    return (file,args,cwd,environment)=>capture_log_process(file,args,cwd,{...process.env,...environment},timeout_ms,file==="docker"&&args[0]==="logs").then(text=>text.trim())
}
export async function capture_log_process(file: string, args: string[], cwd: string, environment: NodeJS.ProcessEnv, timeout_ms=10000, include_stderr=true): Promise<string> {
    const { spawn } = await import("node:child_process")
    return new Promise((resolve,reject) => {
        let output = "", settled = false
        const child = spawn(file,args,{cwd,env:environment,windowsHide:true,stdio:["ignore","pipe","pipe"]})
        const finish = (error?: Error) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(output) }
        const timer = setTimeout(()=>{child.kill();finish(Error("Node management command timed out"))},timeout_ms)
        const append = (text: string) => { output = tail_bytes(output + text) }
        child.stdout.setEncoding("utf8").on("data",append); child.stderr.setEncoding("utf8").on("data",(text:string)=>{if(include_stderr)append(text)})
        child.once("error",()=>finish(Error("Node management command unavailable")))
        child.once("close",code=>finish(code===0?undefined:Object.assign(Error("Node management command failed"),{exit_code:code})))
    })
}
