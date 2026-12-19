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
    const ownership=process_graph(parse_cli(["-nn","pc","-nabo","--owners","eva@example.com","--members","john@ppl.example.com:rw","--member-root","D:/shared"]))
    assert.equal(ownership.length,1);assert.equal(ownership[0].request.values.owners,"eva@example.com");assert.equal(ownership[0].request.values.members,"john@ppl.example.com:rw");assert.equal(ownership[0].request.values.member_root,"D:/shared")
})

test("resource membership flags support project-only roots, independent grants and local recovery revisions",async t=>{
    const root=mkdtempSync(join(tmpdir(),"jazu-resource-policy-")),file=join(root,"config.json"),node={id:"pc",roles:["api"],access:{owners:["site-owner"],passkeys:0 as const}}
    t.after(()=>rmSync(root,{recursive:true,force:true}));t.mock.method(console,"log",()=>{})
    writeFileSync(file,JSON.stringify({servers:[node]}))
    const options={config_file:file,project:"calc",share_root:"D:/projects/calc",owners:"eva@example.com",members:"john@ppl.example.com:rw,site-owner:r",passkeys:"1"}
    await policy_command(node,options)
    const saved=JSON.parse(readFileSync(file,"utf8")).servers[0].access
    assert.deepEqual(saved.owners,["site-owner"]);assert.deepEqual(saved.projects.calc.members,{"john@ppl.example.com":"rw","site-owner":"r"});assert(saved.projects.calc.revision)
    await policy_command(node,options);const next=JSON.parse(readFileSync(file,"utf8")).servers[0].access;assert.notEqual(next.projects.calc.revision,saved.projects.calc.revision)
    assert.throws(()=>policy_from_flags(undefined,{members:"eva@example.com:rw,eva@example.com:r"}),/Duplicate/)
    assert.throws(()=>policy_from_flags(undefined,{project:"calc",share_root:"relative",owners:"none"}))
    assert.deepEqual(policy_from_flags(undefined,{owners:"none",members:"none"}),{owners:[],members:{}})
})
