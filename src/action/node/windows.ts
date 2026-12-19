/* Local Windows nodes run in the owner's interactive session; no passwords or service-account desktop. */
import { existsSync, mkdirSync, readFileSync, writeFileSync, realpathSync, statfsSync, lstatSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
import { parseEnv } from "node:util"
import type { site_config } from "../../../shared/config.ts"
import { validate_nodes, type Node_Config } from "../../../shared/nodes.ts"
import type { flags } from "../../cli/config.ts"
import { available_node_port } from "./port.ts"
import { command, type Command, type Managed_Status } from "./update.ts"
import { node_secrets } from "./secrets.ts"
import { mutate_node_catalog } from "./catalog.ts"
import { read_log, log_lines, redact_log, node_log_environment } from "./control.ts"
import { node_health } from "./health.ts"
import { enroll_node_cloud } from "./enroll.ts"

const quote = (value: string) => "'" + value.replace(/'/g, "''") + "'"
const directory = (node: Node_Config) => join(node.deployment!.site_directory!, ".server", "nodes", node.id)
const digest = (text: string) => createHash("sha256").update(text).digest("hex")
export function windows_task_script(node: Node_Config, runner: string): string {
    validate_nodes([node])
    const task = quote(node.deployment!.service!)
    const launcher = `$ErrorActionPreference='Stop'\n$runtime=Start-Process -FilePath ${quote(process.execPath)} -ArgumentList ${quote('"'+runner+'"')} -WorkingDirectory ${quote(node.deployment!.site_directory!)} -WindowStyle Hidden -Wait -PassThru\nexit $runtime.ExitCode\n`
    const argument = quote("-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand " + Buffer.from(launcher, "utf16le").toString("base64"))
    return `$ProgressPreference='SilentlyContinue'\n$ErrorActionPreference='Stop'\n$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name\n$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ${argument} -WorkingDirectory ${quote(node.deployment!.site_directory!)}\n$trigger=New-ScheduledTaskTrigger -AtLogOn -User $user\n$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited\n$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries\n$existing=Get-ScheduledTask -TaskName ${task} -ErrorAction SilentlyContinue\nif($existing -and ($existing.Description -ne ${quote("JAZU " + node.id + " " + digest(runner))})){throw 'Existing task belongs to another installation'}\nRegister-ScheduledTask -TaskName ${task} -Description ${quote("JAZU " + node.id + " " + digest(runner))} -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null\n`
}
async function powershell(script: string, root: string, run: Command): Promise<string> {
    // EncodedCommand transports literal PowerShell source, never interpolated command arguments.
    return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from("$ProgressPreference='SilentlyContinue';" + script, "utf16le").toString("base64")], root)
}
export function windows_runtime_arguments(node: Node_Config, entry = fileURLToPath(new URL("../../main.ts", import.meta.url))): string[] {
    return [entry, "node", "--config", join(directory(node), "config.json"), "--env", join(directory(node), "node.env")]
}
async function protect_directory(path: string, run: Command): Promise<void> {
    await powershell(`$ErrorActionPreference='Stop';$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;& icacls.exe ${quote(path)} '/inheritance:r' '/grant:r' ('*'+$sid+':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' | Out-Null;if($LASTEXITCODE -ne 0){throw 'Cannot protect node state'}`, path, run)
}
export function windows_control_script(node: Node_Config, start: boolean): string {
    const task = quote(node.deployment!.service!), runner = join(directory(node), "runner.cjs")
    // A task launcher and its supervisor can survive independently. Never trust a PID alone.
    return [
        "$ErrorActionPreference='Stop'",
        `$task=Get-ScheduledTask -TaskName ${task}`,
        `if($task.Description -ne ${quote("JAZU " + node.id + " " + digest(runner))}){throw 'Scheduled task belongs to another installation'}`,
        ...(start ? ["if($task.State -eq 'Disabled'){throw 'Node task is disabled; use node update to restore its registration'}"] : []),
        "if($task.State -eq 'Running'){Stop-ScheduledTask -InputObject $task}",
        `$lock=${quote(join(directory(node),"runner.lock"))}`,
        "if(Test-Path -LiteralPath $lock){",
        "  $runnerProcessId=0; if(-not [int]::TryParse((Get-Content -LiteralPath $lock -Raw).Trim(),[ref]$runnerProcessId) -or $runnerProcessId -le 0){throw 'Invalid node supervisor lock'}",
        "  $managedProcess=Get-CimInstance Win32_Process -Filter ('ProcessId='+$runnerProcessId)",
        "  if($managedProcess){",
        `    $expectedCommand='^"?'+[regex]::Escape(${quote(process.execPath)})+'"?\\s+"?'+[regex]::Escape(${quote(runner)})+'"?\\s*$'`,
        `    if($managedProcess.ExecutablePath -ne ${quote(process.execPath)} -or $managedProcess.CommandLine -notmatch $expectedCommand){throw 'Node supervisor lock refers to another process'}`,
        "    & taskkill.exe /PID $runnerProcessId /T /F | Out-Null",
        "    if($LASTEXITCODE -ne 0 -and (Get-Process -Id $runnerProcessId -ErrorAction SilentlyContinue)){throw 'Node supervisor could not be stopped'}",
        "  }",
        "}",
        `for($attempt=0;$attempt -lt 5;$attempt++){if((Get-ScheduledTask -TaskName ${task}).State -ne 'Running'){break};Start-Sleep -Milliseconds 250}`,
        `if((Get-ScheduledTask -TaskName ${task}).State -eq 'Running'){throw 'Previous node task has not stopped'}`,
        ...(start ? [`Start-ScheduledTask -TaskName ${task}`] : [])
    ].join("\n")
}
async function supervisor_active(node: Node_Config, run: Command): Promise<boolean|null> {
    try {
        const value=JSON.parse(await run(process.execPath,[join(directory(node),"runner.cjs"),"status"],node.deployment!.site_directory!))
        return typeof value.active==="boolean"?value.active:null
    } catch { return null }
}
export async function write_windows_runtime(node: Node_Config, config: site_config, environment: NodeJS.ProcessEnv, run: Command = command): Promise<void> {
    const d = node.deployment!, state = directory(node)
    mkdirSync(state, { recursive: true })
    if (!lstatSync(state).isDirectory() || lstatSync(state).isSymbolicLink()) throw Error("Windows node state must be a regular directory")
    await protect_directory(state, run)
    const runner = join(state, "runner.cjs"), source = readFileSync(new URL("./windows_runner.cjs", import.meta.url), "utf8")
    const manifest = join(state, "installation.json")
    if (existsSync(manifest)) {
        const previous = JSON.parse(readFileSync(manifest, "utf8"))
        if (previous.directory !== realpathSync(d.directory)) throw Error("Windows node belongs to another checkout")
        if (existsSync(runner) && digest(readFileSync(runner, "utf8")) !== previous.runner_hash) throw Error("Windows node runner has outside edits")
    } else if (existsSync(runner)) throw Error("Windows node runner already exists without an installation manifest")
    const secrets = node_secrets(node.roles, { ...environment, JAZU_ORIGIN: d.origin ?? config.base_url })
    if (/[\r\n"]/.test(environment.SERVER_ROOT ?? "")) throw Error("SERVER_ROOT must be a single absolute path")
    writeFileSync(join(state, "node.env"), secrets + `JAZU_NODE_ID=${node.id}\nJAZU_HTTP_PORT=${d.http_port}\nSERVER_ROOT="${environment.SERVER_ROOT || "/"}"\n`)
    writeFileSync(join(state, "config.json"), JSON.stringify({ ...config, servers: [node] }, null, 2))
    writeFileSync(runner, source)
    writeFileSync(join(state, "runtime.json"), JSON.stringify({ executable: process.execPath, args: windows_runtime_arguments(node), root: d.site_directory, cloudflared: "cloudflared.exe" }))
    writeFileSync(manifest, JSON.stringify({ directory: realpathSync(d.directory), runner_hash: digest(source) }))
    await powershell(windows_task_script(node, runner), d.site_directory!, run)
}
export async function new_windows_node(root: string, flags: flags, config: site_config, authored?: Node_Config, run: Command = command): Promise<void> {
    if (String(flags.node_new_method ?? "script") !== "script") throw Error("Windows local provisioning supports script installations; use a Linux target for exe/container")
    const id = String(flags.node_target), prior = authored?.deployment
    if (prior && (prior.platform !== "win32" || realpathSync(prior.site_directory!) !== realpathSync(root))) throw Error("This node already belongs to another installation")
    await run("cloudflared.exe", ["--version"], root)
    const branch = (await run("git", ["branch", "--show-current"], root)).trim()
    if (!branch) throw Error("Windows script installation requires a checkout on a branch")
    const roles = authored?.roles ?? [], port = prior?.http_port ?? (process.env.JAZU_HTTP_PORT ? Number(process.env.JAZU_HTTP_PORT) : await available_node_port())
    const node: Node_Config = { ...authored, id, roles, deployment: { platform: "win32", method: "script", directory: realpathSync(fileURLToPath(new URL("../../../", import.meta.url))), site_directory: realpathSync(root), branch, init: "task-scheduler", service: `jazu-${id}`, service_scope: "user", http_port: port, origin: new URL(config.base_url).origin, health_url: `http://127.0.0.1:${port}/health` } }
    validate_nodes([...config.servers.filter(value => value.id !== id), node])
    await write_windows_runtime(node, config, process.env, run)
    await mutate_node_catalog(String(flags.config_file), nodes => nodes.some(value => value.id === id) ? nodes.map(value => value.id === id ? node : value) : [...nodes, node])
    const marker = join(root, ".cache", "node-local"); mkdirSync(marker, { recursive: true }); writeFileSync(join(marker, id + ".json"), JSON.stringify({ directory: node.deployment!.directory }))
    await enroll_node_cloud(root, flags, node)
    if (!process.env.CLOUDFLARE_API_TOKEN || !roles.some(role => ["repo", "api", "pipeline", "editor"].includes(role))) await start_windows_node(node, run)
    console.log(`Windows node ${id} registered for the current user's logon; logs: ${join(directory(node), "node.log")}`)
}
export async function start_windows_node(node: Node_Config, run: Command = command): Promise<void> {
    const d = node.deployment!, runner = join(directory(node), "runner.cjs")
    if (process.platform !== "win32") throw Error("Windows nodes must be managed on their Windows host")
    // An unavailable pipe must not prevent recovery through our verified scheduled task.
    try { await run(process.execPath, [runner, "stop"], d.site_directory!) } catch {}
    try { await powershell(windows_control_script(node, true), d.site_directory!, run) }
    catch { throw Error(`Cannot start scheduled task ${d.service}; check that it is enabled and belongs to this node installation`) }
    const environment = parseEnv(readFileSync(join(directory(node), "node.env"), "utf8"))
    const http = node.roles.some(role => ["repo", "api", "pipeline", "editor"].includes(role))
    const commit = http ? (await run("git",["rev-parse","HEAD"],d.directory)).trim() : undefined
    if(http&&!/^[a-f0-9]{40,64}$/.test(commit!))throw Error("Cannot determine the installed Windows node commit")
    // A first LAN build and Electron preparation can exceed two minutes on Windows.
    const deadline = Date.now() + 600_000
    for (let attempt = 0; Date.now() < deadline; attempt++) {
        if (http) {
            if (await node_health(node, d.health_url!, environment.ORIGIN_HMAC_SECRET!,{commit})) return
        } else if (await supervisor_active(node,run)) return
        if(attempt&&attempt%30===0)console.log(`Waiting for node ${node.id} readiness; startup log: ${join(directory(node), "node.log")}`)
        if(attempt>=30&&attempt%10===0&&await supervisor_active(node,run)===false)throw Error(`Windows node supervisor exited during startup; inspect ${join(directory(node), "node.log")}`)
        await new Promise(resolve => setTimeout(resolve, 1000))
    }
    throw Error("Windows node did not become ready; inspect " + join(directory(node), "node.log"))
}
export async function activate_windows_nodes(root: string, config: site_config, environment: NodeJS.ProcessEnv, run: Command = command): Promise<void> {
    if (process.platform !== "win32") return
    for (const node of config.servers.filter(value => value.deployment?.platform === "win32")) {
        if (!existsSync(node.deployment!.site_directory!) || realpathSync(node.deployment!.site_directory!) !== realpathSync(root)) continue
        const token = environment[`SERVER_TUNNEL_TOKEN_${node.id.toUpperCase().replace(/-/g, "_")}`]
        if (!node.roles.some(role => ["repo", "api", "pipeline", "editor"].includes(role))) { await start_windows_node(node, run); continue }
        if (!token || !/^[A-Za-z0-9+/_=.-]+$/.test(token)) throw Error(`Cloud did not return the connector token for node ${node.id}`)
        // The private directory's ACL is established before any credentials are written.
        if (!existsSync(join(directory(node), "installation.json"))) throw Error("Windows node installation is missing")
        await protect_directory(directory(node), run)
        writeFileSync(join(directory(node), "tunnel-token"), token + "\n")
        await start_windows_node(node, run)
    }
}
export async function manage_windows_node(node: Node_Config, operation: "status" | "update" | "disable" | "start" | "stop" | "restart" | "logs", roles_changed: boolean, run: Command = command, lines = 80): Promise<Managed_Status> {
    if (process.platform !== "win32") throw Error("Manage Windows nodes on their own Windows host")
    const d = node.deployment!, state = directory(node)
    const config = JSON.parse(readFileSync(join(state, "config.json"), "utf8")) as site_config
    if (realpathSync(d.site_directory!) !== realpathSync(process.cwd())) throw Error("Run Windows node management from its registered site checkout")
    if (operation === "stop") {
        await stop_windows_node(node, run)
    } else if (operation === "start" || operation === "restart") {
        const active = await supervisor_active(node,run)
        if (!active || operation === "restart") await start_windows_node(node, run)
    } else if (operation === "disable") {
        await powershell(`$ErrorActionPreference='Stop';Disable-ScheduledTask -TaskName ${quote(d.service!)} | Out-Null`, d.site_directory!, run)
        await run(process.execPath, [join(state, "runner.cjs"), "stop"], d.site_directory!)
    } else if (operation === "update") {
        if (!roles_changed) console.log("Windows script node uses the current checkout; restarting its installed source")
        await run(process.execPath, [join(state, "runner.cjs"), "stop"], d.site_directory!)
        await write_windows_runtime(node, config, { ...parseEnv(readFileSync(join(state, "node.env"), "utf8")), ...process.env }, run)
        await start_windows_node(node, run)
    }
    const reported = await supervisor_active(node,run),status={active:reported??false}
    let active_known=reported!==null
    if(!status.active&&["status","start","stop","restart","logs"].includes(operation)){
        const task=(await powershell(`$ErrorActionPreference='Stop';(Get-ScheduledTask -TaskName ${quote(d.service!)}).State.ToString()`,d.site_directory!,run)).trim()
        active_known=["Running","Ready","Disabled"].includes(task)
        status.active=task==="Running"
    }
    const disk = statfsSync(d.site_directory!), manifest = JSON.parse(readFileSync(join(d.directory, "package.json"), "utf8"))
    return { id: node.id, method: "script", branch: (await run("git", ["branch", "--show-current"], d.directory)).trim(), commit: (await run("git", ["rev-parse", "HEAD"], d.directory)).trim(), version: manifest.version, roles: node.roles, active: status.active, active_known, available_mib: Math.floor(disk.bavail * disk.bsize / 1048576), ...(operation === "logs" ? {logs: redact_log(read_log(join(state,"node.log"),log_lines(lines)),node_log_environment(node))} : {}), ...(operation === "disable" ? { disabled: true } : operation === "update" ? { updated: true } : {}) }
}

export async function stop_windows_node(node: Node_Config, run: Command = command): Promise<void> {
    const d = node.deployment!
    try { await run(process.execPath, [join(directory(node), "runner.cjs"), "stop"], d.site_directory!) } catch {}
    try { await powershell(windows_control_script(node, false), d.site_directory!, run) }
    catch { throw Error(`Cannot stop scheduled task ${d.service}; check its state and installation ownership`) }
}
