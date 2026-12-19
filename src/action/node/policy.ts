/* Editing public access settings never enrolls a tunnel, restarts a node or deploys cloud resources. */
import { node_access, validate_node_access, type Node_Access } from "../../../shared/node_access.ts"
import type { Node_Config } from "../../../shared/nodes.ts"
import type { flags } from "../../cli/config.ts"
import { mutate_node_catalog } from "./catalog.ts"
import { randomUUID } from "node:crypto"
export const policy_options=["passkeys","users","owner","guest","guest_root","member_root","owners","members","share_root","actions"]
function member_flags(value:string):Record<string,string>{
    if(value==="none")return {}
    if(value.trim().startsWith("{"))return JSON.parse(value)
    const entries=value.split(",").map(entry=>{const at=entry.lastIndexOf(":");if(at<1)throw Error("--members requires account:rights pairs, JSON, or none");return [entry.slice(0,at).trim(),entry.slice(at+1).trim()]})
    if(new Set(entries.map(([id])=>id)).size!==entries.length)throw Error("Duplicate resource member")
    return Object.fromEntries(entries)
}
export function policy_from_flags(base:Node_Access|undefined,flags:flags):Node_Access{
    const policy:Node_Access=structuredClone(base??{})
    if(flags.project!==undefined&&!policy_options.some(key=>flags[key]!==undefined))return policy
    if(flags.project!==undefined){
        const id=String(flags.project),share={...(policy.projects?.[id]??{} as any)}
        if(flags.share_root!==undefined)share.root=String(flags.share_root)
        for(const key of ["owners","members","passkeys"]as const)if(flags[key]!==undefined){
            if(key==="owners")share.owners=String(flags.owners)==="none"?[]:String(flags.owners).split(",").map(value=>value.trim())
            else if(key==="members")share.members=member_flags(String(flags.members))
            else {if(!/^[012]$/.test(String(flags.passkeys)))throw Error("--passkeys requires 0, 1 or 2");share.passkeys=Number(flags.passkeys)}
        }
        if(flags.actions!==undefined)share.actions=JSON.parse(String(flags.actions))
        if(["users","owner","guest","guest_root","member_root"].some(key=>flags[key]!==undefined))throw Error("Project access uses --owners, --members, --passkeys, --share-root and --actions")
        policy.projects={...policy.projects,[id]:share};validate_node_access(policy);return policy
    }
    if(flags.share_root!==undefined||flags.actions!==undefined)throw Error("--share-root and --actions require --project")
    if(flags.owners!==undefined)policy.owners=String(flags.owners)==="none"?[]:String(flags.owners).split(",").map(value=>value.trim())
    if(flags.members!==undefined)policy.members=member_flags(String(flags.members))
    for(const key of ["owner","guest"] as const)if(flags[key]!==undefined){
        if(!["true","false"].includes(String(flags[key])))throw Error("--"+key+" requires true or false")
        policy[key]=String(flags[key])==="true"
    }
    if(flags.passkeys!==undefined){if(!/^[012]$/.test(String(flags.passkeys)))throw Error("--passkeys requires 0, 1 or 2");policy.passkeys=Number(flags.passkeys) as 0|1|2}
    if(flags.users!==undefined)policy.users=String(flags.users)==="none"?[]:String(flags.users).split(",").map(value=>value.trim())
    if(flags.guest_root!==undefined)policy.guest_root=String(flags.guest_root)
    if(flags.member_root!==undefined)policy.member_root=String(flags.member_root)
    validate_node_access(policy)
    return policy
}
export async function policy_command(node:Node_Config,flags:flags):Promise<void>{
    const changed=policy_options.some(key=>flags[key]!==undefined)
    let policy=policy_from_flags(node.access,flags)
    if(changed){
        if(!flags.config_file)throw Error("Editing node access requires an authored config.json")
        await mutate_node_catalog(String(flags.config_file),nodes=>{
            if(!nodes.some(current=>current.id===node.id))throw Error("The node disappeared from the catalog")
            return nodes.map(current=>{
                if(current.id!==node.id)return current
                policy=policy_from_flags(current.access,flags)
                if(flags.project!==undefined)policy.projects![String(flags.project)].revision=randomUUID()
                else policy.revision=randomUUID()
                return {...current,access:policy}
            })
        })
    }
    console.log(flags.json?JSON.stringify({id:node.id,access:node_access(policy),changed},null,2):node.id+" access: "+JSON.stringify(node_access(policy))+(changed?"\nSaved locally. Run node src/main.ts cloud force to apply website access settings.":""))
}
