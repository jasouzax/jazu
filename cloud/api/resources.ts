/* Per-resource administration and project-only file/action access. No global-owner bypass. */
import { read_session, valid_csrf, auth_hash } from "./auth.ts"
import { compute_actor } from "./node_access.ts"
import { resource_catalog, manages_resource, project_share, resource_revision } from "./resource_policy.ts"
import { recent_auth } from "./auth/passkey.ts"
import { encode_key } from "../../shared/work/crypto.ts"
import { bounded_json } from "../../shared/http/json.ts"
import { passkey_access, node_rights, validate_node_access } from "../../shared/node_access.ts"
import {
    resource_rights,
    validate_resource_access,
    filesystem_allowed,
    type Resource_Access
} from "../../shared/resource_access.ts"
import { api_error, sign_origin } from "../security/headers.ts"
import { node_origin } from "./node_origin.ts"
import { add_access_headers } from "../repo/front.ts"
import type { Work_Env } from "./work.ts"
const reply = (data: unknown) => Response.json(data, { headers: { "cache-control": "no-store", vary: "Cookie" } })
export async function resources_route(
    request: Request,
    env: Work_Env,
    upstream: typeof fetch = fetch
): Promise<Response> {
    const session = await read_session(request, env),
        actor = compute_actor(session, env)
    if (!session || !actor) return api_error("not_found", "Not found", 404)
    const url = new URL(request.url)
    if (request.headers.has("origin") && request.headers.get("origin") !== url.origin)
        return api_error("forbidden", "Use this site's resource controls", 403)
    let catalog: Awaited<ReturnType<typeof resource_catalog>>
    try {
        catalog = await resource_catalog(env)
    } catch {
        return api_error("unavailable", "Resource permissions are unavailable", 503)
    }
    if (url.pathname === "/api/_/resources" && request.method === "GET") {
        return reply({
            resources: catalog.resources.flatMap((resource) => {
                if (!passkey_access(resource.passkeys, actor)) return []
                const rights = resource.project
                        ? resource_rights(resource.policy, actor)
                        : node_rights(catalog.policies[resource.node], actor),
                    manage = manages_resource(resource, actor)
                if (!rights.read && !rights.write && !rights.execute && !manage) return []
                const share = resource.project
                    ? project_share(catalog.policies, resource.node, resource.project)
                    : undefined
                return [
                    {
                        key: resource.key,
                        node: resource.node,
                        ...(resource.project
                            ? {
                                  project: resource.project,
                                  actions: rights.execute ? Object.keys(share?.actions ?? {}) : []
                              }
                            : {}),
                        rights,
                        manage,
                        ...(manage
                            ? {
                                  policy: resource.policy,
                                  revision: resource.revision,
                                  base_revision: resource.base_revision
                              }
                            : {})
                    }
                ]
            })
        })
    }
    const match =
        /^\/api\/_\/resources\/(nodes|projects)\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?\/(access|fs|run|token)$/.exec(
            url.pathname
        )
    if (!match || (match[1] === "nodes" && match[3]) || (match[1] === "projects" && !match[3]))
        return api_error("not_found", "Not found", 404)
    const node = match[2],
        project = match[3],
        key = project ? `project:${node}:${project}` : `node:${node}`,
        resource = catalog.resources.find((value) => value.key === key)
    if (!resource || !passkey_access(resource.passkeys, actor)) return api_error("not_found", "Not found", 404)
    const granted=resource_rights(resource.policy,actor)
    if(!granted.read&&!granted.write&&!granted.execute)return api_error("not_found","Not found",404)
    if (!["POST", "PUT"].includes(request.method) || !valid_csrf(request, session))
        return api_error("forbidden", "Use authenticated resource controls with CSRF protection", 403)
    let data: Record<string, any>
    try {
        data = await bounded_json(request, 900 * 1024)
    } catch {
        return api_error("invalid_request", "Invalid resource request", 400)
    }
    if (match[4] === "access") {
        if (request.method !== "PUT" || !manages_resource(resource, actor))
            return api_error("forbidden", "Only this resource's owners may change membership", 403)
        if (data.revision !== resource.revision || data.base_revision !== resource.base_revision)
            return api_error("conflict", "Permissions changed; reload before saving", 409)
        const policy = data.policy as Resource_Access
        try {
            if (
                !policy ||
                typeof policy !== "object" ||
                Array.isArray(policy) ||
                Object.keys(policy).some((key) => !["owners", "members"].includes(key))
            )
                throw Error()
            validate_resource_access(policy)
            if (!project)
                validate_node_access({
                    ...catalog.policies[node],
                    owners: policy.owners ?? [],
                    members: policy.members ?? {}
                })
        } catch (error) {
            return api_error(
                "invalid_policy",
                error instanceof Error && error.message
                    ? error.message
                    : "Use owners and members with r, w and x rights",
                400
            )
        }
        const updated = await env
            .DB!.prepare(
                "INSERT INTO resource_access (resource, base_revision, policy, revision) VALUES (?, ?, ?, 1) ON CONFLICT(resource) DO UPDATE SET base_revision = excluded.base_revision, policy = excluded.policy, revision = CASE WHEN resource_access.base_revision = excluded.base_revision THEN resource_access.revision + 1 ELSE 1 END WHERE (resource_access.base_revision != excluded.base_revision AND ? = 0) OR (resource_access.base_revision = excluded.base_revision AND resource_access.revision = ?) RETURNING revision"
            )
            .bind(
                key,
                resource.base_revision,
                JSON.stringify({ owners: policy.owners ?? [], members: policy.members ?? {} }),
                resource.revision,
                resource.revision
            )
            .first<{ revision: number }>()
        if (!updated) return api_error("conflict", "Permissions changed; reload before saving", 409)
        if (env.SERVER_HUB) {
            const response = await env.SERVER_HUB.get(env.SERVER_HUB.idFromName("main")).fetch(
                new Request("https://server.internal/revoke-computes", {
                    method: "POST",
                    headers: { "x-jazu-role": "worker" }
                })
            )
            if (!response.ok)
                return api_error(
                    "revocation_pending",
                    "Membership saved; connection revocation is unavailable. Recheck resource permissions.",
                    503
                )
        }
        return reply({ saved: true, revision: updated.revision })
    }
    if (!project || request.method !== "POST") return api_error("not_found", "Not found", 404)
    const share = project_share(catalog.policies, node, project)!,
        rights = resource_rights(resource.policy, actor)
    if (match[4] === "token") {
        if ((!rights.read && !rights.write) || !(await recent_auth(request, env, session)))
            return api_error("forbidden", "Sign in again or verify a passkey before creating a project Git token", 403)
        const token = encode_key(crypto.getRandomValues(new Uint8Array(32))),revision=await resource_revision(resource)
        await env.DB!.prepare("DELETE FROM resource_tokens WHERE expires_at <= ? OR (resource = ? AND policy_revision != ?)").bind(Date.now(),resource.key,revision).run()
        const issued=await env
            .DB!.prepare(
                "INSERT INTO resource_tokens (token_hash, subject, username, resource, policy_revision, expires_at) SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM resource_tokens WHERE subject = ? AND resource = ? AND policy_revision = ?) < 20 RETURNING token_hash"
            )
            .bind(
                await auth_hash(token),
                session.subject,
                session.email,
                resource.key,
                revision,
                Date.now() + 30 * 86400000,
                session.subject,resource.key,revision
            )
            .first<{token_hash:string}>()
        if(!issued)return api_error("token_limit","At most twenty active Git tokens per account and project; expire or invalidate older tokens first",429)
        return reply({ username: session.email, token, expires_in: 30 * 86400 })
    }
    if (
        match[4] === "fs"
            ? !filesystem_allowed(rights, String(data.op))
            : !rights.execute || typeof data.action !== "string" || !Object.hasOwn(share.actions ?? {}, data.action)
    )
        return api_error("forbidden", "This operation is not granted", 403)
    const origin = node_origin(env, node)
    if (!origin || !env.ORIGIN_HMAC_SECRET) return api_error("node_offline", "Project node is unavailable", 503)
    // No caller-controlled paths outside the virtual project root, commands, args or identity headers.
    const body = JSON.stringify({ project, operation: match[4], request: data, rights }),
        target = new URL("/resource", origin)
    const headers = await sign_origin(new Request(target, { method: "POST", body }), env.ORIGIN_HMAC_SECRET, "resource")
    headers.set("content-type", "application/json")
    add_access_headers(headers, env)
    try {
        const response = await upstream(
            new Request(target, {
                method: "POST",
                body,
                headers,
                redirect: "manual",
                signal: AbortSignal.timeout(40000)
            })
        )
        if (response.status >= 300 && response.status < 400)
            return api_error("node_offline", "Project node is unavailable", 503)
        return new Response(response.body, {
            status: response.status,
            headers: { "content-type": "application/json", "cache-control": "no-store", vary: "Cookie" }
        })
    } catch {
        return api_error("node_offline", "Project node is unavailable", 503)
    }
}
