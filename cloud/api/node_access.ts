/* Read current D1 proof; global owner privileges keep their separate two-passkey rule. */
import { compute_access, parse_access_catalog, type Resolved_Node_Access, type Compute_Actor, type Compute_Access } from "../../shared/node_access.ts"
import { actor_policies } from "./resource_policy.ts"
import { read_session, read_session_hash, type Auth_Session } from "./auth.ts"
import { host_user } from "./auth/host.ts"
import type { Work_Env } from "./work.ts"
export function compute_policies(env: Work_Env): Record<string, Resolved_Node_Access> {
    if(env.NODE_ACCESS===undefined)return {}
    return parse_access_catalog(env.NODE_ACCESS)
}
export function compute_actor(session: Auth_Session | null, env: Work_Env): Compute_Actor | null {
    if(!session)return null
    const host=!!host_user(env)
    return {subject:session.subject,...(session.subject.startsWith("jazu:")?{account:session.email}:{}),owner:session.owner_setup===true||session.role==="owner",passkeys:session.passkey_count??0,verified:session.passkey_verified===true,host}
}
export async function request_actor(request:Request,env:Work_Env):Promise<Compute_Actor|null>{
    if(!request.headers.get("cookie")?.includes("jazu_session="))return null
    return actor_policies(compute_actor(await read_session(request,env),env),env)
}
export async function socket_actor(session:string|undefined,subject:string|undefined,env:Work_Env):Promise<Compute_Actor|null>{
    if(!session)return null
    const current=await read_session_hash(session,env,"")
    if(!current||current.subject!==subject)throw Error("Compute session expired")
    return actor_policies(compute_actor(current,env),env)
}
export function permitted_node(env:Work_Env,id:string,actor:Compute_Actor|null):Compute_Access|null{
    const policies=actor?.policies??compute_policies(env)
    return compute_access(Object.hasOwn(policies,id)?policies[id]:undefined,actor)
}
export function any_compute(env:Work_Env,actor:Compute_Actor|null):boolean{
    const policies=actor?.policies??compute_policies(env)
    return Object.values(policies).some(policy=>compute_access(policy,actor)!==null)||!!actor?.owner&&compute_access(undefined,actor)==="control"
}
