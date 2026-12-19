/* Config is the recovery authority; live membership edits use optimistic D1 updates. */
import {
    parse_access_catalog,
    validate_node_access,
    type Resolved_Node_Access,
    type Compute_Actor,
    type Project_Share
} from "../../shared/node_access.ts"
import {
    validate_resource_access,
    is_resource_owner,
    explicit_access,
    type Resource_Access
} from "../../shared/resource_access.ts"
import { auth_hash } from "./auth.ts"
import type { Work_Env } from "./work.ts"
export type Resource = {
    key: string
    node: string
    project?: string
    policy: Resource_Access
    passkeys: 0 | 1 | 2
    revision: number
    base_revision: string
}
export async function resource_catalog(
    env: Work_Env
): Promise<{ policies: Record<string, Resolved_Node_Access>; resources: Resource[] }> {
    const base = parse_access_catalog(env.NODE_ACCESS ?? "{}"),
        policies = structuredClone(base),
        resources: Resource[] = []
    const rows = Object.values(base).some(
        (policy) => explicit_access(policy) || Object.keys(policy.projects ?? {}).length
    )
        ? (
              await env
                  .DB!.prepare("SELECT resource, base_revision, policy, revision FROM resource_access")
                  .all<{ resource: string; base_revision: string; policy: string; revision: number }>()
          ).results
        : []
    const add = async (
        key: string,
        node: string,
        policy: Resource_Access,
        passkeys: 0 | 1 | 2,
        project?: string,
        revision?: string
    ) => {
        const base_revision = await auth_hash(
            JSON.stringify({
                owners: [...(policy.owners ?? [])].sort(),
                members: Object.fromEntries(
                    Object.entries(policy.members ?? {}).sort(([a], [b]) => a.localeCompare(b))
                ),
                passkeys,
                reset: revision ?? ""
            })
        )
        const row = rows.find((row) => row.resource === key && row.base_revision === base_revision)
        let current: Resource_Access = { owners: policy.owners ?? [], members: policy.members ?? {} }
        if (row) {
            current = JSON.parse(row.policy)
            validate_resource_access(current)
            if (Object.keys(current).some((key) => !["owners", "members"].includes(key)))
                throw Error("Invalid stored resource policy")
        }
        resources.push({ key, node, project, policy: current, passkeys, revision: row?.revision ?? 0, base_revision })
        return current
    }
    for (const [id, policy] of Object.entries(base)) {
        if (explicit_access(policy))
            Object.assign(
                policies[id],
                await add(`node:${id}`, id, policy, policy.passkeys, undefined, policy.revision)
            )
        for (const [project, share] of Object.entries(policy.projects ?? {}))
            Object.assign(
                policies[id].projects![project],
                await add(
                    `project:${id}:${project}`,
                    id,
                    share,
                    share.passkeys ?? policy.passkeys,
                    project,
                    share.revision
                )
            )
    }
    for (const policy of Object.values(policies)) validate_node_access(policy)
    return { policies, resources }
}
export async function actor_policies(actor: Compute_Actor | null, env: Work_Env): Promise<Compute_Actor | null> {
    if (!actor) return null
    const catalog = await resource_catalog(env)
    return { ...actor, policies: catalog.policies }
}
export const manages_resource = (resource: Resource, actor: Compute_Actor | null) =>
    !!actor &&
    is_resource_owner(resource.policy, actor) &&
    (actor.host || resource.passkeys === 0 || (actor.passkeys >= resource.passkeys && actor.verified))
export const resource_revision = (resource: Resource) =>
    auth_hash(
        JSON.stringify({
            base: resource.base_revision,
            revision: resource.revision,
            policy: resource.policy,
            passkeys: resource.passkeys
        })
    )
export function project_share(
    policies: Record<string, Resolved_Node_Access>,
    node: string,
    id: string
): Project_Share | undefined {
    return Object.hasOwn(policies, node) && Object.hasOwn(policies[node].projects ?? {}, id)
        ? policies[node].projects![id]
        : undefined
}
