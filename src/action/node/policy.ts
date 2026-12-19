/* Editing public access settings never enrolls a tunnel, restarts a node or deploys cloud resources. */
import { node_access, validate_node_access, type Node_Access } from "../../../shared/node_access.ts"
import type { Node_Config } from "../../../shared/nodes.ts"
import type { flags } from "../../cli/config.ts"
import { mutate_node_catalog } from "./catalog.ts"
export const policy_options=["passkeys","users","owner","guest","guest_root"]
export function policy_from_flags(base:Node_Access|undefined,flags:flags):Node_Access{
    const policy:Node_Access={...base}
    for(const key of ["owner","guest"] as const)if(flags[key]!==undefined){
        if(!["true","false"].includes(String(flags[key])))throw Error("--"+key+" requires true or false")
        policy[key]=String(flags[key])==="true"
    }
    if(flags.passkeys!==undefined){if(!/^[012]$/.test(String(flags.passkeys)))throw Error("--passkeys requires 0, 1 or 2");policy.passkeys=Number(flags.passkeys) as 0|1|2}
    if(flags.users!==undefined)policy.users=String(flags.users)==="none"?[]:String(flags.users).split(",").map(value=>value.trim())
    if(flags.guest_root!==undefined)policy.guest_root=String(flags.guest_root)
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
            return nodes.map(current=>current.id===node.id?{...current,access:policy=policy_from_flags(current.access,flags)}:current)
        })
    }
    console.log(flags.json?JSON.stringify({id:node.id,access:node_access(policy),changed},null,2):node.id+" access: "+JSON.stringify(node_access(policy))+(changed?"\nSaved locally. Run node src/main.ts cloud force to apply website access settings.":""))
}
