import type { IncomingMessage } from "node:http"
import type { Editor, Editor_Command } from "./index.ts"
import { verify_origin } from "../../../shared/sign.ts"
import { api_error } from "../../../shared/http.ts"
import { Fs_Error } from "../../../shared/host/fs.ts"
import { is_owner_action } from "../../../shared/content/editor.ts"

export async function editor_transport(incoming: IncomingMessage, editor: Editor, secret: string, seen: Map<string, number>,projects:Record<string,unknown>={}): Promise<Response> {
    const purpose = incoming.headers["x-jazu-client"]
    if (incoming.method !== "POST" || !["editor-owner","editor-collaborator","editor-resource","editor-member"].includes(String(purpose))) return api_error("unauthorized", "Signed owner or collaborator command required", 401)
    const chunks: Buffer[] = []; let size = 0
    incoming.setTimeout(15000, () => incoming.destroy())
    for await (const part of incoming) { size += part.length; if (size > 512 * 1024) return api_error("body_too_large", "Page content exceeds 512 KiB", 413); chunks.push(part) }
    incoming.setTimeout(0)
    const headers = new Headers()
    for (const [name, value] of Object.entries(incoming.headers)) if (typeof value === "string" && name.startsWith("x-jazu-")) headers.set(name, value)
    const request = new Request(`http://127.0.0.1${incoming.url}`, { method: "POST", headers, body: Buffer.concat(chunks) })
    if (!await verify_origin(request, secret, seen)) return api_error("unauthorized", "Invalid editor signature", 401)
    try {
        const input = await request.json() as Editor_Command
        if (input.action === 'preview' && input.blocks !== undefined && purpose !== 'editor-owner') return api_error('forbidden', 'Owner required', 403)
        if (typeof input.editor_user !== "string" || !input.editor_user || input.editor_user.length > 512) return api_error("forbidden", "Verified editor identity required; reload the page", 403)
        if (is_owner_action(input.action) && (purpose !== "editor-owner" || input.target !== undefined)) return api_error("forbidden", "Only the site owner manages content, packages and plugins", 403)
        const private_action = ["drafts", "preview", "publish", "discard"].includes(input.action)
        if (private_action && input.action !== "discard") {
            const summary = editor.drafts.summary(editor.drafts.read(input.editor_user))
            for (const project of summary.projects) if (Object.hasOwn(projects, project) && input.action !== "drafts" && !input.draft_grants?.includes(project)) return api_error("forbidden", "Explicit project membership required", 403)
        }
        if (input.target === "project" && input.kind !== "note" && Object.hasOwn(projects, input.project ?? "") && !(purpose === "editor-resource" && input.action === "view")) return api_error("forbidden", "Use the project's resource controls", 403)
        if(input.target==="research"&&input.kind!=="note"&&Object.hasOwn(projects,input.project??"")&&purpose!=="editor-resource")return api_error("forbidden","Explicit project membership required",403)
        if (input.action === "members" && purpose !== "editor-owner") return api_error("forbidden", "Administrator required", 403)
        // The Worker alone names the collaborator, inside the signed body; owners are never narrowed by it.
        if(purpose!=="editor-resource")delete input.resource
        if(purpose==="editor-resource"){
            const view = input.target === "project" && input.action === "view" && Object.hasOwn(projects, input.project ?? "")
            if(!(view || input.target === "research" && ["read", "edit", "status"].includes(input.action))||!input.resource||input.resource.project!==input.project||input.resource.subject!==input.editor_user||typeof input.resource.read!=="boolean"||typeof input.resource.write!=="boolean")return api_error("forbidden","Invalid project grant",403)
            if((input.action==="read"||view)?!input.resource.read:input.action==="edit"?!input.resource.write:!input.resource.read&&!input.resource.write)return api_error("forbidden","Project operation not granted",403)
            delete input.actor
            delete input.viewer
        }
        else if (purpose === "editor-member") {
            if (input.action !== "view" || input.target !== "project" || typeof input.viewer?.email !== "string" || typeof input.viewer.account !== "boolean") return api_error("forbidden", "Members may only view their projects", 403)
        }
        else if (purpose === "editor-owner") { delete input.actor; delete input.viewer }
        else if (input.administrator || input.people) return api_error("forbidden", "Administrator metadata requires owner authority", 403)
        else if (input?.action !== "status" && !private_action && (input?.target !== "research" || typeof input.actor !== "string")) return api_error("forbidden", "Collaborators may only read and edit project research", 403)
        if (purpose !== "editor-owner" && private_action && typeof input.actor !== "string") return api_error("forbidden", "Collaborator identity required", 403)
        let data = input?.action === "status" ? editor.status(input.operation,input.resource?`${input.resource.project}:${input.resource.subject}`:undefined,input.editor_user) : ["publish", "package_install", "package_remove"].includes(input?.action) || input?.target === "project" && ["create", "edit"].includes(input.action) ? editor.submit(input) : await editor.command(input)
        if (input.target === "project" && input.action === "list") {
            // CMS authority cannot enumerate resources excluded from the website owner's membership.
            const result = data as { projects: { id: string, name: string }[] }
            data = { ...result, projects: result.projects.filter(project => !Object.hasOwn(projects, project.id)) }
        }
        return Response.json({ data }, { headers: { "cache-control": "no-store" } })
    }
    catch (error) { return api_error(error instanceof Fs_Error ? error.code : "editor_failed", error instanceof Error ? error.message : "Content operation failed", 409) }
}
