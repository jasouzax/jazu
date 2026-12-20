/* Compute permissions are independent of website ownership and custom API policy. */
import {node_id} from "./protocol/nodes.ts"
import { validate_resource_access, explicit_access, resource_rights, all_rights, full_rights, no_rights, type Resource_Access, type Resource_Actor, type Rights } from "./resource_access.ts"
export type Project_Action = { command: string, args?: string[] }
export type Project_Share = { root: string, owners?: string[], members?: Record<string,string>, passkeys?: 0|1|2, actions?: Record<string,Project_Action>, revision?:string }
export type Node_Access = Resource_Access & { owner?: boolean, users?: string[], passkeys?: 0 | 1 | 2, guest?: boolean, guest_root?:string, member_root?:string, projects?: Record<string,Project_Share>, revision?:string }
export type Resolved_Node_Access = Node_Access & Required<Pick<Node_Access,"owner"|"users"|"passkeys"|"guest"|"guest_root">>
export type Compute_Access = "read" | "write" | "control"
export type Compute_Actor = Resource_Actor & { owner: boolean, passkeys: number, verified: boolean, host?: boolean, policies?: Record<string,Resolved_Node_Access> }
export const default_node_access = { owner: true, users: [] as string[], passkeys: 2 as const, guest: false, guest_root:"/" }
export function validate_node_access(value: unknown): asserts value is Node_Access {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Node access must be an object")
    const policy = value as Node_Access
    if (Object.keys(policy).some(key => !["owner", "users", "passkeys", "guest", "guest_root", "member_root", "owners", "members", "projects", "revision"].includes(key))) throw Error("Unknown node access setting")
    if(policy.revision!==undefined&&(typeof policy.revision!=="string"||!/^[a-zA-Z0-9_-]{1,64}$/.test(policy.revision)))throw Error("Invalid local access revision")
    validate_resource_access(policy)
    if(Object.values(policy.members??{}).some(rights=>rights!=="rwx"&&/[rw]/.test(rights))&&!policy.member_root)throw Error("Partial node file grants require an explicit member_root shared directory")
    if(policy.member_root!==undefined)validate_node_access({guest_root:policy.member_root})
    if(policy.projects!==undefined){
        if(!policy.projects||typeof policy.projects!=="object"||Array.isArray(policy.projects)||Object.keys(policy.projects).length>64)throw Error("Invalid project shares")
        for(const [id,share] of Object.entries(policy.projects)){
            if(!node_id(id)||!share||typeof share!=="object"||Array.isArray(share)||Object.keys(share).some(key=>!["root","owners","members","passkeys","actions","revision"].includes(key)))throw Error("Invalid project share")
            validate_resource_access(share)
            if(!explicit_access(share))throw Error("Project shares require explicit owners or members")
            validate_node_access({guest_root:share.root,passkeys:share.passkeys,revision:share.revision})
            if(!share.root)throw Error("Project shares require an absolute root")
            if(share.actions!==undefined&&(!share.actions||typeof share.actions!=="object"||Array.isArray(share.actions)||Object.keys(share.actions).length>32))throw Error("Invalid approved actions")
            for(const [name,action] of Object.entries(share.actions??{}))if(!node_id(name)||!action||typeof action!=="object"||Object.keys(action).some(key=>!["command","args"].includes(key))||typeof action.command!=="string"||!action.command||action.command.length>4096||/[\x00-\x1f]/.test(action.command)||action.args!==undefined&&(!Array.isArray(action.args)||action.args.length>64||action.args.some(arg=>typeof arg!=="string"||arg.length>4096||arg.includes("\0"))))throw Error("Invalid approved action; use command and fixed args, without a shell")
        }
    }
    if(policy.guest===true&&!policy.guest_root)throw Error("Guest access requires an explicit guest_root shared directory")
    if(policy.guest_root!==undefined&&(typeof policy.guest_root!=="string"||!(/^(?:\/|[A-Za-z]:[\\/])/.test(policy.guest_root))||/[\x00-\x1f]/.test(policy.guest_root)||policy.guest_root.split(/[\\/]/).some(part=>part===".."||part===".")))throw Error("guest_root must be an absolute directory on the node")
    for (const key of ["owner", "guest"] as const) if (policy[key] !== undefined && typeof policy[key] !== "boolean") throw Error("Node access " + key + " must be boolean")
    if (policy.passkeys !== undefined && ![0, 1, 2].includes(policy.passkeys)) throw Error("Node access passkeys must be 0, 1 or 2")
    if (policy.users !== undefined && (!Array.isArray(policy.users) || policy.users.length > 32 || policy.users.some(subject => typeof subject !== "string" || !subject || subject.length > 255 || /[\s@\x00-\x1f]/.test(subject)) || new Set(policy.users).size !== policy.users.length)) throw Error("Node access users must list distinct immutable Google subjects, not emails")
}
export function node_access(value?: Node_Access): Resolved_Node_Access {
    if (value !== undefined) validate_node_access(value)
    return { ...default_node_access, ...value, users: [...(value?.users ?? [])] }
}
export function passkey_access(passkeys:0|1|2,actor:Compute_Actor|null):boolean{return !!actor&&(!!actor.host||passkeys===0||actor.passkeys>=passkeys&&actor.verified)}
export function node_rights(policy:Node_Access|undefined,actor:Compute_Actor|null):Rights{
    const access = node_access(policy)
    if(!passkey_access(access.passkeys,actor))return {...no_rights}
    return explicit_access(access)?resource_rights(access,actor):actor&&(access.owner&&actor.owner||access.users.includes(actor.subject))?{...full_rights}:{...no_rights}
}
export function compute_access(policy: Node_Access | undefined, actor: Compute_Actor | null): Compute_Access | null {
    const access = node_access(policy), rights=node_rights(access,actor)
    if(all_rights(rights))return "control"
    if(rights.write)return "write"
    if(rights.read||rights.execute)return "read"
    return access.guest ? "read" : null
}
export function access_catalog(nodes: { id: string, access?: Node_Access }[]): Record<string, Resolved_Node_Access> {
    return Object.fromEntries(nodes.map(node => [node.id, node_access(node.access)]))
}
export function parse_access_catalog(text:string):Record<string,Resolved_Node_Access>{
    const value:unknown=JSON.parse(text)
    if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length>32)throw Error("Invalid compute policies")
    return Object.fromEntries(Object.entries(value).map(([id,policy])=>{if(!node_id(id))throw Error("Invalid compute node");return [id,node_access(policy as Node_Access)]}))
}
