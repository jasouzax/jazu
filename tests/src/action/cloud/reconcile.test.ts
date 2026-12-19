import {test} from "node:test"
import assert from "node:assert/strict"
import {reconciliation_imports,assert_safe_enrollment} from "../../../../src/action/cloud/reconcile.ts"
import {enrollment_targets,enrollment_access} from "../../../../src/action/cloud/deploy.ts"
import type {Cloud_Inventory} from "../../../../src/action/cloud/discover.ts"

test("focused enrollment retains other deployed grants instead of publishing pending local edits",()=>{
    const config={servers:[{id:"home",roles:["api"],access:{guest:true,guest_root:"/pending-share"}},{id:"pc",roles:["api"],access:{passkeys:1 as const}}]}
    const inventory:Cloud_Inventory={imports:[],variables:{},inherited:[],existing_worker:true,deployed_access:{home:{passkeys:2}}}
    const policies=enrollment_access(config,inventory,"pc")
    assert.deepEqual(policies.home,{passkeys:2});assert.equal(policies.pc.passkeys,1)
    const first=enrollment_access(config,{...inventory,deployed_access:undefined},"pc");assert(!Object.hasOwn(first,"home"))
    assert.equal(enrollment_access(config,inventory).home.guest,true)
})
test("partial applies import only missing resources and refuse conflicting state identities",()=>{
    const inventory={imports:[{address:'cloudflare_dns_record.site["*.example.com"]',id:'zone/dns'},{address:'cloudflare_zero_trust_access_application.node["home"]',id:'account/app'}]} as Cloud_Inventory
    const state={resources:[{mode:'managed',type:'cloudflare_dns_record',name:'site',instances:[{index_key:'*.example.com',attributes:{id:'dns'}}]}]}
    const document=reconciliation_imports(inventory,state)
    assert(document.includes('cloudflare_zero_trust_access_application.node["home"]'))
    assert(!document.includes('cloudflare_dns_record.site'))
    assert.equal(reconciliation_imports({...inventory,imports:[inventory.imports[0]]},state),'')
    state.resources[0].instances[0].attributes.id='foreign'
    assert.throws(()=>reconciliation_imports(inventory,state),/another resource/)
})

test("node enrollment permits additions and updates but blocks removals and replacements",()=>{
    assert_safe_enrollment({resource_changes:[{change:{actions:["create"]}},{change:{actions:["update"]}},{change:{actions:["no-op"]}}]})
    for(const actions of [["delete"],["delete","create"],["create","delete"]]) assert.throws(()=>assert_safe_enrollment({resource_changes:[{address:"existing.node",change:{actions}}]}),/existing.node/)
})

test("enrolling one node leaves other nodes Access applications and connectors outside its targets",()=>{
    const targets=enrollment_targets({servers:[{id:"home",roles:["api"]},{id:"windows-pc",roles:["api","browser","editor"]}]},"windows-pc")
    assert(targets.includes("cloudflare_workers_script.router"))
    assert(targets.includes('cloudflare_zero_trust_access_application.node["windows-pc"]'))
    assert(!targets.some(target=>target.includes('["home"]')))
    assert(!targets.some(target=>target.includes("large_assets")))
    assert.throws(()=>enrollment_targets({servers:[]},"missing"),/not in the public catalog/)
    assert.throws(()=>assert_safe_enrollment({resource_changes:[{address:'cloudflare_zero_trust_access_application.node["home"]',change:{actions:["update"]}}]},"windows-pc"),/another node/)
})
