import {test} from "node:test"
import assert from "node:assert/strict"
import {inspect_node,inspect_nodes,node_table,observe_command} from "../../../../src/action/node/observe.ts"
import type {Node_Config} from "../../../../shared/nodes.ts"
import {resolve_config} from "../../../../shared/config.ts"
const node:Node_Config={id:"desk",roles:["api","editor"],deployment:{method:"script",directory:"/srv/desk",branch:"master",service:"jazu-desk"}}
function environment(t: {after(fn:()=>void):void}) {
    const names=["ORIGIN_HMAC_SECRET","ACCESS_CLIENT_ID","ACCESS_CLIENT_SECRET","SERVER_SSH","SERVER_SSH_DESK"],saved=Object.fromEntries(names.map(name=>[name,process.env[name]]))
    process.env.ORIGIN_HMAC_SECRET="s".repeat(32);process.env.ACCESS_CLIENT_ID="synthetic-id";process.env.ACCESS_CLIENT_SECRET="synthetic-private";delete process.env.SERVER_SSH;delete process.env.SERVER_SSH_DESK
    t.after(()=>{for(const name of names){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name]}})
}
const config={base_url:"https://example.com",servers:[node]}
const health=(id="desk",roles=["api","editor"],ready=true)=>Response.json({id,roles,ready,commit:"a".repeat(40)})
test("signed node probes report only verified services and refuse redirects",async t=>{
    environment(t)
    const report=await inspect_node("/absent",config,node,false,{local:()=>false,request:(async(url,init)=>{
        assert.equal(url,"https://desk-server.example.com/health");assert.equal(init?.redirect,"error")
        const headers=new Headers(init?.headers);assert.equal(headers.get("CF-Access-Client-Secret"),"synthetic-private");assert.equal(headers.get("x-jazu-client"),"node-management");assert(!headers.has("Cookie"));assert(init?.signal);return health()
    }) as typeof fetch})
    assert.equal(report.state,"ready");assert.deepEqual(report.services.map(item=>item.state),["running","running"])
    assert(!JSON.stringify(report).includes("synthetic-private"))
    const partial=await inspect_node("/absent",config,node,false,{local:()=>false,request:(async()=>health("desk",["api"])) as typeof fetch})
    assert.equal(partial.state,"degraded");assert.equal(partial.services[1].state,"inactive")
})
test("unverified identities, oversized replies, access denials and network failures never become ready",async t=>{
    environment(t)
    for(const [request,state]of [[async()=>health("other"),"unverified"],[async()=>new Response("x".repeat(20000)),"unverified"],[async()=>new Response(null,{status:403}),"unverified"],[async()=>{throw Error("synthetic-private")},"unreachable"]] as const){
        const report=await inspect_node("/absent",config,node,false,{local:()=>false,request:request as typeof fetch})
        assert.equal(report.state,state);assert(report.services.every(item=>item.state==="unknown"));assert(!JSON.stringify(report).includes("synthetic-private"))
    }
    delete process.env.ORIGIN_HMAC_SECRET
    const report=await inspect_node("/absent",config,node,false,{local:()=>false,request:(async()=>{throw Error("must not fetch")}) as typeof fetch})
    assert.equal(report.state,"unverified")
})
test("service controller state is distinct from HTTP readiness and local probes omit Access credentials",async t=>{
    environment(t)
    const manage=(async()=>({active:false,version:"0.12.0"})) as any
    const report=await inspect_node("/absent",config,node,false,{local:()=>true,manage,request:(async()=>{throw Error("offline")}) as typeof fetch})
    assert.equal(report.state,"stopped");assert.equal(report.process_active,false);assert.equal(report.ready,null)
    const unknown=await inspect_node("/absent",config,node,false,{local:()=>true,manage:(async()=>({active:false,active_known:false,version:"0.12.0"})) as any,request:(async()=>{throw Error("offline")}) as typeof fetch})
    assert.equal(unknown.state,"unreachable");assert.equal(unknown.process_active,null);assert(unknown.services.every(service=>service.state==="unknown"))
    const starting=await inspect_node("/absent",config,node,false,{local:()=>true,manage:(async()=>({active:true,version:"0.12.0"})) as any,request:(async(_url,init)=>{assert(!new Headers(init?.headers).has("CF-Access-Client-Secret"));return health("desk",["api","editor"],false)}) as typeof fetch})
    assert.equal(starting.state,"starting");assert(starting.services.every(item=>item.state==="starting"))
})
test("inventory bounds concurrency, retains catalog order and survives one failed node",async t=>{
    environment(t);let active=0,maximum=0
    const servers=Array.from({length:9},(_,index)=>({...node,id:"node-"+index}))
    const rows=await inspect_nodes("/absent",{...config,servers},false,{local:()=>false,request:(async(url)=>{
        active++;maximum=Math.max(maximum,active);await new Promise(resolve=>setTimeout(resolve,5));active--
        const id=new URL(String(url)).hostname.split("-server")[0];if(id==="node-1")throw Error("offline");return health(id)
    }) as typeof fetch})
    assert(maximum<=4);assert.deepEqual(rows.map(item=>item.id),servers.map(item=>item.id));assert.equal(rows[1].state,"unreachable");assert.equal(rows[8].state,"ready")
    assert(node_table(rows).includes("api:running"));assert(!node_table(rows).includes("synthetic-private"));assert(node_table([]).includes("No nodes configured"))
})
test("management dispatch preserves configuration and does not turn a stop into disable or update",async t=>{
    environment(t);const cfg=resolve_config(config),before=JSON.stringify(cfg),calls:string[]=[],messages:unknown[]=[]
    t.mock.method(console,"log",(value:unknown)=>messages.push(value))
    await observe_command("/absent",{node_selected:true,node_target:"desk",json:true},cfg,["stop"],{local:()=>false,request:(async()=>{throw Error("stopped")}) as typeof fetch,manage:(async(_nodes:Node_Config[],_id:string|undefined,operation:string)=>{calls.push(operation);return {active:false,version:"0.12.0"}}) as any})
    assert.deepEqual(calls,["stop"]);assert.equal(JSON.stringify(cfg),before);assert.equal(JSON.parse(String(messages[0])).id,"desk")
    await assert.rejects(observe_command("/absent",{node_selected:true,node_target:"missing"},cfg,["status"]),/not configured/)
})

test("inventory filters configured services and controls reject role-filter ambiguity",async t=>{
    environment(t);const messages:unknown[]=[];t.mock.method(console,"log",(value:unknown)=>messages.push(value))
    const cfg=resolve_config({...config,servers:[node,{id:"browser-node",roles:["browser"]}]}),deps={local:()=>false,request:(async()=>health()) as typeof fetch}
    await observe_command("/absent",{role:"api",json:true},cfg,["list"],deps)
    assert.deepEqual(JSON.parse(String(messages[0])).map((item:{id:string})=>item.id),["desk"])
    await assert.rejects(observe_command("/absent",{role:"api"},cfg,["stop"],deps),/whole node/)
    await assert.rejects(observe_command("/absent",{role:"missing"},cfg,["list"],deps),/Unknown node service/)
})
