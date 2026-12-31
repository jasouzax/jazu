import type { worker_env } from "../router/index.ts"
import { read_session, valid_csrf } from "./auth.ts"
import { api_error, sign_origin } from "../security/headers.ts"
import { node_origin } from "./node_origin.ts"
import { add_access_headers } from "../repo/front.ts"
import { resource_catalog } from "./resource_policy.ts"
import { compute_actor } from "./node_access.ts"
import { passkey_access } from "../../shared/node_access.ts"
import { resource_rights } from "../../shared/resource_access.ts"
import { author_address, type Content_Member } from "../../shared/content/project_authors.ts"
import { is_owner_action } from "../../shared/content/editor.ts"

export async function editor_route(request: Request, env: worker_env, upstream: typeof fetch = fetch): Promise<Response> {
    const session = await read_session(request, env)
    const owner = session?.role === "owner" && !session.passkey_pending
    // Signed-in clients may only reach research commands; the editor node checks the project's collaborator list.
    if (!session || !owner && (session.role !== "client" || !session.email)) return api_error("not_found", "Not found", 404)
    if (request.method !== "POST") return api_error("method_not_allowed", "Use POST", 405)
    if (!valid_csrf(request, session)) return api_error("forbidden", "Owner session and CSRF headers required", 403)
    if (!request.headers.get("content-type")?.startsWith("application/json")) return api_error("unsupported_media_type", "Use JSON", 415)
    const reader = request.body?.getReader(), chunks: Uint8Array[] = []; let size = 0
    let deadline: AbortSignal | undefined
    if (!reader) return api_error("invalid_request", "Command required", 400)
    try {
        while (true) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 512 * 1024) return api_error("body_too_large", "Content exceeds 512 KiB", 413); chunks.push(part.value) }
        const bytes = new Uint8Array(size); let offset = 0
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
        const body = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
        const command = JSON.parse(body) as Record<string, unknown> | null
        if (!command || typeof command !== "object" || Array.isArray(command)) return api_error("invalid_request", "Command required", 400)
        if (!owner && is_owner_action(command.action)) return api_error("not_found", "Not found", 404)
        if (!owner && command.action === 'preview' && command.blocks !== undefined) return api_error('not_found', 'Not found', 404)
        delete command.administrator; delete command.people; delete command.viewer
        if (owner) command.administrator = { email: author_address(session.email), name: session.name }
        else command.viewer = { email: session.email, account: !!session.account || session.subject.startsWith("host:") }
        if (command.action === "members" && (!owner || command.target !== "research")) return api_error("not_found", "Not found", 404)
        const names = async (members: Content_Member[], saved = false) => Promise.all(members.map(async member => {
            const email = author_address(member.email)
            const row = await env.DB?.prepare("SELECT name FROM auth_users WHERE lower(email) = ? ORDER BY created_at DESC LIMIT 1").bind(email.endsWith("@jasouza.localhost") ? email.replace(/@jasouza\.localhost$/, "@localhost") : email).first<{ name: string }>()
            return { email, name: row?.name || (saved ? member.name : "") || "" }
        }))
        if (command.action === "members" && Array.isArray(command.members)) {
            if (command.members.length > 100 || command.members.some(member => !member || typeof member.email !== "string" || typeof member.write !== "boolean")) return api_error("invalid_request", "Invalid authors", 400)
            command.people = await names(command.members as Content_Member[])
        }
        const result_body = async (response: Response): Promise<BodyInit | null> => {
            if (!response.ok || command.action !== "read" || command.target !== "research") return response.body
            const body = await response.json() as { data?: { members?: Content_Member[], authors?: string[] } }
            if (body.data?.members) {
                const people = await names(body.data.members, true)
                body.data.members = body.data.members.map(member => ({ ...member, name: people.find(person => person.email === member.email)?.name || member.name }))
                body.data.authors = body.data.members.map(member => member.name && member.name !== member.email ? `${member.name} <${member.email}>` : member.email)
            }
            return JSON.stringify(body)
        }
        delete command.resource
        delete command.editor_user; delete command.draft_grants
        command.editor_user = session.subject
        const forward = async (value: Record<string, unknown>, purpose: string, origin: string): Promise<Response> => {
            if (!env.ORIGIN_HMAC_SECRET) throw new Error("Editor signing is unavailable")
            const configured = new URL(origin)
            if (configured.origin !== origin || configured.username || configured.password || configured.protocol !== "https:" && !(configured.protocol === "http:" && ["127.0.0.1", "localhost"].includes(configured.hostname))) throw new Error("Editor origin must be HTTPS or loopback")
            const target = new URL("/editor", origin), signed_body = JSON.stringify(value)
            const headers = await sign_origin(new Request(target, { method: "POST", body: signed_body }), env.ORIGIN_HMAC_SECRET, purpose)
            headers.set("content-type", "application/json"); add_access_headers(headers, env)
            deadline = AbortSignal.timeout(20000)
            return upstream(new Request(target, { method: "POST", headers, body: signed_body, redirect: "manual", signal: deadline }))
        }
        if (["drafts", "preview", "publish", "discard"].includes(String(command.action))) {
            const catalog = await resource_catalog(env), context = typeof command.project === "string" ? catalog.resources.find(resource => resource.project === command.project) : undefined
            const origin = node_origin(env, context?.node ?? new URL(request.url).searchParams.get("node"))
            if (!origin) return api_error("editor_offline", "Editor node is unavailable", 503)
            const purpose = owner ? "editor-owner" : "editor-collaborator"
            if (owner) delete command.actor; else command.actor = session.email!.toLowerCase()
            const metadata = await forward({ action: "drafts", path: "/", lang: command.lang, editor_user: session.subject, ...(owner ? {} : { actor: command.actor }) }, purpose, origin)
            if (metadata.status >= 300 && metadata.status < 400) return api_error("editor_offline", "Editor node is unavailable", 503)
            if (!metadata.ok) return new Response(metadata.body, { status: metadata.status, headers: { "content-type": "application/json", "cache-control": "no-store", vary: "Cookie" } })
            const data = (await metadata.json() as { data: { projects: string[], owner: boolean } }).data, grants: string[] = []
            if (command.action !== "discard") {
                if (data.owner && !owner) return api_error("not_found", "Owner drafts unavailable", 404)
                for (const project of data.projects || []) {
                    const resources = catalog.resources.filter(resource => resource.project === project)
                    if (!resources.length) continue
                    if (resources.length !== 1) return api_error("not_found", "Project unavailable", 404)
                    const resource = resources[0], actor = compute_actor(session, env), rights = resource_rights(resource.policy, actor)
                    if (node_origin(env, resource.node) !== origin || !passkey_access(resource.passkeys, actor) || (command.action === "publish" ? !rights.write : !rights.read && !rights.write)) return api_error("not_found", "Project unavailable", 404)
                    grants.push(project)
                }
            }
            command.draft_grants = grants
            const response = await forward(command, purpose, origin)
            if (response.status >= 300 && response.status < 400) return api_error("editor_offline", "Editor node is unavailable", 503)
            return new Response(await result_body(response), { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store", vary: "Cookie", "x-jazu-editor-node": context?.node || new URL(request.url).searchParams.get("node") || Object.entries(JSON.parse(env.NODE_ORIGINS || "{}")).find(([, value]) => value === origin)?.[0] || "personal" } })
        }
        // Catalog-managed codebases keep their independent grants and native roots; site-owner CMS authority cannot bypass them.
        if (command.target === "project" && (await resource_catalog(env)).resources.some(resource => resource.project === command.project)) return api_error("not_found", "Use the project's resource controls", 404)
        let purpose=owner?"editor-owner":"editor-collaborator",project_node:string|undefined
        if(command.target==="research"&&command.kind!=="note"&&typeof command.project==="string"){
            const catalog=await resource_catalog(env),resources=catalog.resources.filter(resource=>resource.project===command.project)
            if(resources.length){
                if(resources.length!==1)return api_error("not_found","Project unavailable",404)
                const resource=resources[0],actor=compute_actor(session,env),rights=resource_rights(resource.policy,actor)
                if(!passkey_access(resource.passkeys,actor)||(command.action==="read"?!rights.read:command.action==="edit"?!rights.write:command.action==="status"?!rights.read&&!rights.write:true))return api_error("not_found","Project unavailable",404)
                command.resource={project:command.project,subject:session.subject,read:rights.read,write:rights.write};project_node=resource.node;purpose="editor-resource"
            }
        }
        if (!owner && command.action !== "status" && command.target !== "research") return api_error("not_found", "Not found", 404)
        // The caller never names the collaborator: the verified session does, inside the signed body.
        if (owner||purpose==="editor-resource") delete command.actor; else command.actor = session.email.toLowerCase()
        const signed_body = JSON.stringify(command)
        const origin = node_origin(env, project_node??new URL(request.url).searchParams.get("node"))
        if (!origin || !env.ORIGIN_HMAC_SECRET) return api_error("editor_offline", "Editor node is unavailable", 503)
        const configured = new URL(origin)
        if (configured.origin !== origin || configured.username || configured.password || configured.protocol !== "https:" && !(configured.protocol === "http:" && ["127.0.0.1", "localhost"].includes(configured.hostname))) return api_error("editor_offline", "Editor origin must be HTTPS or loopback", 503)
        const target = new URL("/editor", origin)
        const headers = await sign_origin(new Request(target, { method: "POST", body: signed_body }), env.ORIGIN_HMAC_SECRET, purpose)
        headers.set("content-type", "application/json"); add_access_headers(headers, env)
        deadline = AbortSignal.timeout(20000)
        const response = await upstream(new Request(target, { method: "POST", headers, body: signed_body, redirect: "manual", signal: deadline }))
        if (response.status >= 300 && response.status < 400) return api_error("editor_offline", "Editor node is unavailable", 503)
        return new Response(await result_body(response), { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store", vary: "Cookie", "x-jazu-editor-node": project_node || new URL(request.url).searchParams.get("node") || Object.entries(JSON.parse(env.NODE_ORIGINS || "{}")).find(([, value]) => value === origin)?.[0] || "personal" } })
    } catch (error) {
        if (deadline?.aborted || error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) return api_error("editor_timeout", "Editor node did not respond in time; the save may still be running", 504)
        return api_error("editor_offline", "Could not reach the Editor node; check that its Editor service is running", 503)
    }
    finally { await reader.cancel().catch(() => {}) }
}
