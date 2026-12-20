/* Signed project transport: native paths and executable arguments are authored locally, never supplied by a browser. */
import type { IncomingMessage } from "node:http"
import { execFile } from "node:child_process"
import { type Project_Share } from "../../shared/node_access.ts"
import { configured_projects } from "./config/access.ts"
import { type Rights } from "../../shared/resource_access.ts"
import { scoped_fs } from "../../shared/host/scoped_fs.ts"
import { Fs_Error } from "../../shared/host/fs.ts"
import type { Fs_Request, Fs_Result } from "../../shared/protocol/wire.ts"
import { bounded_json } from "../../shared/http/json.ts"
import { verify_origin } from "../../shared/sign.ts"
import { api_error } from "../../shared/http.ts"
export function node_projects(root: string, id?: string): Record<string, Project_Share> {
    return id ? configured_projects(root, id) : {}
}
export async function project_files(share: Project_Share, rights: Rights, input: Fs_Request): Promise<Fs_Result> {
    return scoped_fs(share.root, rights, input)
}
export class Project_Transport {
    readonly #busy = new Set<string>()
    private readonly projects: Record<string, Project_Share>
    constructor(projects: Record<string, Project_Share>) {
        this.projects = projects
    }
    async handle(incoming: IncomingMessage, secret: string, seen: Map<string, number>): Promise<Response> {
        if (incoming.method !== "POST" || incoming.headers["x-jazu-client"] !== "resource")
            return api_error("unauthorized", "Signed resource command required", 401)
        const headers = new Headers()
        for (const [name, value] of Object.entries(incoming.headers))
            if (typeof value === "string" && (name.startsWith("x-jazu-") || name === "content-type"))
                headers.set(name, value)
        const request = new Request(`http://127.0.0.1${incoming.url}`, {
            method: "POST",
            headers,
            body: incoming as any,
            duplex: "half"
        } as RequestInit)
        incoming.setTimeout(15000, () => incoming.destroy())
        try {
            // Bound before signature verification (which needs a cloned body).
            const data = await bounded_json(request, 900 * 1024)
            incoming.setTimeout(0)
            const signed = new Request(request.url, { method: "POST", headers, body: JSON.stringify(data) })
            if (!(await verify_origin(signed, secret, seen)))
                return api_error("unauthorized", "Invalid resource signature", 401)
            if (typeof data.project !== "string" || !Object.hasOwn(this.projects, data.project))
                return api_error("not_found", "Project unavailable", 404)
            const share = this.projects[data.project],
                rights = data.rights as Rights
            if (!rights || [rights.read, rights.write, rights.execute].some((value) => typeof value !== "boolean"))
                return api_error("forbidden", "Missing resource permissions", 403)
            if (data.operation === "fs")
                return Response.json(
                    { result: await project_files(share, rights, data.request) },
                    { headers: { "cache-control": "no-store" } }
                )
            if (
                data.operation !== "run" ||
                !rights.execute ||
                typeof data.request?.action !== "string" ||
                !Object.hasOwn(share.actions ?? {}, data.request.action)
            )
                return api_error("forbidden", "Action is not approved", 403)
            if (this.#busy.has(data.project) || this.#busy.size >= 4)
                return api_error("busy", "Project action already running or node busy", 429)
            this.#busy.add(data.project)
            try {
                const action = share.actions![data.request.action]
                const env = Object.fromEntries(
                    ["PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE"].flatMap((key) =>
                        process.env[key] ? [[key, process.env[key]!]] : []
                    )
                )
                const result = await new Promise<{ code: number; stdout: string; stderr: string }>((done) =>
                    execFile(
                        action.command,
                        action.args ?? [],
                        {
                            cwd: share.root,
                            env,
                            shell: false,
                            windowsHide: true,
                            timeout: 30000,
                            maxBuffer: 256 * 1024,
                            encoding: "utf8"
                        },
                        (error, stdout, stderr) =>
                            done({
                                code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
                                stdout,
                                stderr
                            })
                    )
                )
                return Response.json({ result }, { headers: { "cache-control": "no-store" } })
            } finally {
                this.#busy.delete(data.project)
            }
        } catch (error) {
            return api_error(
                error instanceof Fs_Error ? error.code : "resource_failed",
                "Project operation failed",
                error instanceof Fs_Error ? 403 : 400
            )
        } finally {
            incoming.setTimeout(0)
        }
    }
}
