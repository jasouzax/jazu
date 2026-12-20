/* Editing public access settings never enrolls a tunnel, restarts a node or deploys cloud resources. */
import { node_access, validate_node_access, type Node_Access } from "../../../shared/node_access.ts"
import type { Node_Config } from "../../../shared/nodes.ts"
import type { flags } from "../../cli/config.ts"
import { mutate_node_catalog } from "./catalog.ts"
import { randomUUID } from "node:crypto"
import { explicit_access, validate_resource_access, type Resource_Access } from "../../../shared/resource_access.ts"
export const membership_options=["add_owner","remove_owner","set_member","remove_member"]
export const policy_options=["passkeys","users","owner","guest","guest_root","member_root","owners","members","share_root","actions",...membership_options]
function edit_membership(policy: Resource_Access, flags: flags, legacy?: Node_Access): void {
    if (!membership_options.some(key => flags[key] !== undefined)) return
    if (!explicit_access(policy)) {
        if (flags.add_owner === undefined) throw Error("Set explicit ownership first with --add-owner ACCOUNT or node access --owners; legacy website-owner access has no account address")
        policy.owners = []
        policy.members = Object.fromEntries((legacy?.users ?? []).map(subject => [subject, "rwx"]))
    }
    const add = flags.add_owner === undefined ? [] : String(flags.add_owner).split(",").map(value => value.trim())
    const remove = flags.remove_owner === undefined ? [] : String(flags.remove_owner).split(",").map(value => value.trim())
    if(add.some(id=>remove.includes(id)))throw Error("Cannot add and remove the same owner together")
    const removed = flags.remove_member === undefined ? [] : String(flags.remove_member).split(",").map(value => value.trim())
    const set = flags.set_member === undefined ? {} : member_flags(String(flags.set_member))
    if(Object.keys(set).some(id=>removed.includes(id)))throw Error("Cannot set and remove the same member together")
    policy.owners = [...new Set([...(policy.owners ?? []), ...add])].filter(id => !remove.includes(id))
    policy.members = Object.fromEntries(Object.entries({...policy.members,...set}).filter(([id]) => !removed.includes(id)))
    // Validate removals too, including when the principal is not currently present.
    validate_resource_access({owners:[...new Set(remove)],members:Object.fromEntries(removed.map(id=>[id,""]))})
}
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
        edit_membership(share,flags)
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
    edit_membership(policy,flags,policy)
    validate_node_access(policy)
    return policy
}
export function membership_view(node: Node_Config, policy: Node_Access, project?: string) {
    const resolved=node_access(policy),share=project===undefined?resolved:resolved.projects?.[project]
    if(!share)throw Error("Project share is not configured on this node")
    const explicit=explicit_access(share)
    const users=[...(share.owners??[]).map(principal=>({principal,owner:true,rights:"rwx",source:"explicit"})),...Object.entries(share.members??{}).map(([principal,rights])=>({principal,owner:false,rights,source:"explicit"}))]
    if(!explicit){
        if(resolved.owner)users.push({principal:"(website owner)",owner:false,rights:"rwx",source:"legacy"})
        for(const principal of resolved.users)users.push({principal,owner:false,rights:"rwx",source:"legacy"})
    }
    return {id:node.id,...(project?{project}:{}),source:"local",mode:explicit?"explicit":"legacy",passkeys:share.passkeys??resolved.passkeys,guest:project?false:resolved.guest,users}
}
export async function policy_command(node:Node_Config,flags:flags,users_view=false):Promise<void>{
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
    if(users_view){
        const view=membership_view(node,policy,flags.project===undefined?undefined:String(flags.project))
        if(flags.json)console.log(JSON.stringify({...view,changed},null,2))
        else{
            console.log(`${node.id}${view.project?" / "+view.project:""} users (local ${view.mode} policy; passkeys: ${view.passkeys}; guest: ${view.guest})`)
            const rows=[["ACCOUNT / SUBJECT","ROLE","RIGHTS"],...view.users.map(user=>[user.principal,user.source==="legacy"?"legacy control":user.owner?"owner":"member",user.rights||"none"])]
            const widths=rows[0].map((_,index)=>Math.max(...rows.map(row=>row[index].length)))
            console.log(view.users.length?rows.map(row=>row.map((value,index)=>value.padEnd(widths[index])).join("  ").trimEnd()).join("\n"):"No users have explicit access.")
            console.log(changed?"Saved locally. Run node src/main.ts cloud force to replace deployed membership with this policy.":"Local configuration only; live website membership may differ. Manage deployed grants through Account > Resource access.")
        }
        return
    }
    console.log(flags.json?JSON.stringify({id:node.id,access:node_access(policy),changed},null,2):node.id+" access: "+JSON.stringify(node_access(policy))+(changed?"\nSaved locally. Run node src/main.ts cloud force to apply website access settings.":""))
}
