/* Compute permissions are independent of website ownership and custom API policy. */
import {node_id} from "./protocol/nodes.ts"
export type Node_Access = { owner?: boolean, users?: string[], passkeys?: 0 | 1 | 2, guest?: boolean, guest_root?:string }
export type Compute_Access = "read" | "control"
export type Compute_Actor = { subject: string, owner: boolean, passkeys: number, verified: boolean, host?: boolean }
export const default_node_access = { owner: true, users: [] as string[], passkeys: 2 as const, guest: false, guest_root:"/" }
export function validate_node_access(value: unknown): asserts value is Node_Access {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Node access must be an object")
    const policy = value as Node_Access
    if (Object.keys(policy).some(key => !["owner", "users", "passkeys", "guest", "guest_root"].includes(key))) throw Error("Unknown node access setting")
    if(policy.guest===true&&!policy.guest_root)throw Error("Guest access requires an explicit guest_root shared directory")
    if(policy.guest_root!==undefined&&(typeof policy.guest_root!=="string"||!(/^(?:\/|[A-Za-z]:[\\/])/.test(policy.guest_root))||/[\x00-\x1f]/.test(policy.guest_root)||policy.guest_root.split(/[\\/]/).some(part=>part===".."||part===".")))throw Error("guest_root must be an absolute directory on the node")
    for (const key of ["owner", "guest"] as const) if (policy[key] !== undefined && typeof policy[key] !== "boolean") throw Error("Node access " + key + " must be boolean")
    if (policy.passkeys !== undefined && ![0, 1, 2].includes(policy.passkeys)) throw Error("Node access passkeys must be 0, 1 or 2")
    if (policy.users !== undefined && (!Array.isArray(policy.users) || policy.users.length > 32 || policy.users.some(subject => typeof subject !== "string" || !subject || subject.length > 255 || /[\s@\x00-\x1f]/.test(subject)) || new Set(policy.users).size !== policy.users.length)) throw Error("Node access users must list distinct immutable Google subjects, not emails")
}
export function node_access(value?: Node_Access): Required<Node_Access> {
    if (value !== undefined) validate_node_access(value)
    return { ...default_node_access, ...value, users: [...(value?.users ?? [])] }
}
export function compute_access(policy: Node_Access | undefined, actor: Compute_Actor | null): Compute_Access | null {
    const access = node_access(policy)
    if (actor && (access.owner && actor.owner || access.users.includes(actor.subject)) && (actor.host || access.passkeys === 0 || actor.passkeys >= access.passkeys && actor.verified)) return "control"
    return access.guest ? "read" : null
}
export function access_catalog(nodes: { id: string, access?: Node_Access }[]): Record<string, Required<Node_Access>> {
    return Object.fromEntries(nodes.map(node => [node.id, node_access(node.access)]))
}
export function parse_access_catalog(text:string):Record<string,Required<Node_Access>>{
    const value:unknown=JSON.parse(text)
    if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length>32)throw Error("Invalid compute policies")
    return Object.fromEntries(Object.entries(value).map(([id,policy])=>{if(!node_id(id))throw Error("Invalid compute node");return [id,node_access(policy as Node_Access)]}))
}
