import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {policy_command,policy_from_flags} from "../../../../src/action/node/policy.ts"
import {parse_cli} from "../../../../src/cli/parse.ts"
import {process_graph} from "../../../../src/cli/schedule.ts"
test("policy editing is local, preserves deployment/roles and merges concurrent edits",async t=>{
    const root=mkdtempSync(join(tmpdir(),"jazu-node-policy-")),file=join(root,"config.json")
    t.after(()=>rmSync(root,{recursive:true,force:true}));t.mock.method(console,"log",()=>{})
    const node={id:"pc",roles:["api","browser"]};writeFileSync(file,JSON.stringify({servers:[node],owner:{email:"keep@example.com"}}))
    const before=readFileSync(file,"utf8");await policy_command(node,{config_file:file});assert.equal(readFileSync(file,"utf8"),before)
    await Promise.all([policy_command(node,{config_file:file,passkeys:"1"}),policy_command(node,{config_file:file,users:"google-subject",owner:"false"})])
    const config=JSON.parse(readFileSync(file,"utf8"));assert.equal(config.servers[0].access.passkeys,1);assert.deepEqual(config.servers[0].access.users,["google-subject"]);assert.equal(config.servers[0].access.owner,false)
    assert.deepEqual(config.servers[0].roles,node.roles);assert.equal(config.owner.email,"keep@example.com")
    const saved=readFileSync(file,"utf8");await assert.rejects(policy_command(node,{config_file:file,guest:"true"}),/guest_root/);assert.equal(readFileSync(file,"utf8"),saved)
    assert.equal(policy_from_flags(undefined,{passkeys:"0"}).passkeys,0)
    assert.throws(()=>policy_from_flags(undefined,{owner:"yes"}));assert.throws(()=>policy_from_flags(undefined,{passkeys:""}))
})
test("named access commands are tasks and never schedule deployment",()=>{
    for(const words of [["node","access","pc","--passkeys","1"],["--node-access","pc"],["-nh","pc"]]){
        const graph=process_graph(parse_cli(words));assert.equal(graph.length,1);assert.equal(graph[0].target,"pc");assert.equal(graph[0].kind,"task");assert.deepEqual(graph[0].request.modifiers,["access"])
    }
    assert.equal(parse_cli(["node","new","pc","--guest-root","D:/shared","--guest","true"]).actions[0].values.guest_root,"D:/shared")
    const setup=process_graph(parse_cli(["-nn","pc","-nabo","--passkeys","1"]))
    assert.equal(setup.length,1);assert.equal(setup[0].request.values.passkeys,"1");assert.deepEqual(JSON.parse(setup[0].request.values.node_new_roles),["api","browser","editor"])
})
