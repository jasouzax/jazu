import {test} from "node:test"
import assert from "node:assert/strict"
import {compute_access,node_access,validate_node_access} from "../../shared/node_access.ts"
import {validate_nodes} from "../../shared/nodes.ts"
test("node access defaults to owner with two distinct credentials and proof",()=>{
    const owner={subject:"owner",owner:true,passkeys:2,verified:true}
    assert.equal(compute_access(undefined,owner),"control")
    for(const actor of [null,{...owner,owner:false},{...owner,verified:false},{...owner,passkeys:1}])assert.equal(compute_access(undefined,actor),null)
    for(const count of [0,1,2] as const){
        const policy={passkeys:count,users:["member"]}
        assert.equal(compute_access(policy,{...owner,subject:"member",owner:false,passkeys:count,verified:count>0}),"control")
        if(count)assert.equal(compute_access(policy,{...owner,passkeys:count-1}),null)
    }
    assert.equal(compute_access({owner:false,users:["member"],passkeys:0},owner),null)
    assert.equal(compute_access({guest:true,guest_root:"/shared"},null),"read")
    assert.equal(compute_access({guest:true,guest_root:"/shared"},{...owner,verified:false}),"read")
    assert.equal(node_access().guest,false)
})
test("invalid policy, emails as subjects and implicit guest roots fail validation",()=>{
    for(const access of [null,[],{passkeys:3},{passkeys:"0"},{guest:"true"},{guest:true},{owner:null},{users:["a@example.com"]},{users:["id","id"]},{guest_root:"/shared/../private"},{extra:true}]){
        assert.throws(()=>validate_node_access(access));assert.throws(()=>validate_nodes([{id:"pc",roles:["api"],access}]))
    }
})
