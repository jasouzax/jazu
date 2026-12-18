import {test} from "node:test"
import assert from "node:assert/strict"
import {reconciliation_imports,assert_safe_enrollment} from "../../../../src/action/cloud/reconcile.ts"
import type {Cloud_Inventory} from "../../../../src/action/cloud/discover.ts"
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
