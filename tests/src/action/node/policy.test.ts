import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {policy_command,policy_from_flags,membership_view} from "../../../../src/action/node/policy.ts"
import {parse_cli} from "../../../../src/cli/parse.ts"
import {process_graph} from "../../../../src/cli/schedule.ts"
import {request_flags} from "../../../../src/cli/run.ts"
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

test("incremental membership edits preserve other users and isolate project ownership",async t=>{
    const root=mkdtempSync(join(tmpdir(),"jazu-membership-edit-")),file=join(root,"config.json")
    t.after(()=>rmSync(root,{recursive:true,force:true}));t.mock.method(console,"log",()=>{})
    const node={id:"pc",roles:["api"],access:{owners:["first"],members:{reader:"r"},member_root:"D:/shared",projects:{calc:{root:"D:/calc",owners:["project-owner"],members:{}}}}}
    writeFileSync(file,JSON.stringify({servers:[node]}))
    await Promise.all([policy_command(node,{config_file:file,add_owner:"second"},true),policy_command(node,{config_file:file,set_member:"writer:wx"},true)])
    let saved=JSON.parse(readFileSync(file,"utf8")).servers[0].access
    assert.deepEqual(saved.owners,["first","second"]);assert.deepEqual(saved.members,{reader:"r",writer:"wx"})
    const revision=saved.revision
    await policy_command(node,{config_file:file,remove_owner:"first",remove_member:"reader"},true)
    saved=JSON.parse(readFileSync(file,"utf8")).servers[0].access
    assert.deepEqual(saved.owners,["second"]);assert.deepEqual(saved.members,{writer:"wx"});assert.notEqual(saved.revision,revision)
    await policy_command(node,{config_file:file,project:"calc",add_owner:"project-two",set_member:"project-reader:r"},true)
    saved=JSON.parse(readFileSync(file,"utf8")).servers[0].access
    assert.deepEqual(saved.owners,["second"]);assert.deepEqual(saved.projects.calc.owners,["project-owner","project-two"])
    assert.deepEqual(saved.projects.calc.members,{"project-reader":"r"})
    const view=membership_view(node,saved,"calc");assert.equal(view.source,"local");assert.equal(view.mode,"explicit");assert.equal(view.users.length,3)
    const before=readFileSync(file,"utf8");await policy_command({...node,access:saved},{config_file:file,project:"calc"},true);assert.equal(readFileSync(file,"utf8"),before)
    assert.throws(()=>policy_from_flags(saved,{add_owner:"second",remove_owner:"second"}),/same owner/)
    assert.throws(()=>policy_from_flags(saved,{set_member:"writer:r",remove_member:"writer"}),/same member/)
    assert.throws(()=>policy_from_flags(saved,{remove_member:"bad address"}),/Members must map/)
    const many=Object.fromEntries(Array.from({length:40},(_,index)=>["member-"+index,"rwx"]))
    assert.deepEqual(policy_from_flags({owners:["owner"],members:many},{remove_member:Object.keys(many).join(",")}).members,{})
    assert.throws(()=>membership_view(node,saved,"missing"),/not configured/)
})

test("node users reports legacy grants and requires explicit ownership before partial edits",()=>{
    const node={id:"pc",roles:["api"]}
    const legacy=membership_view(node,{users:["google-subject"]})
    assert.equal(legacy.mode,"legacy");assert.deepEqual(legacy.users.map(user=>user.principal),["(website owner)","google-subject"])
    assert.throws(()=>policy_from_flags({users:["google-subject"]},{set_member:"eva@example.com:rwx"}),/explicit ownership/)
    assert.deepEqual(policy_from_flags({users:["google-subject"]},{add_owner:"eva@example.com"}).members,{"google-subject":"rwx"})
    for(const words of [["node","users","pc"],["--node-users","pc"],["-nq","pc"],["node","users","pc","--set-member","eva@example.com:rwx"]]){
        const parsed=parse_cli(words),graph=process_graph(parsed);assert.equal(graph.length,1);assert.equal(graph[0].kind,"task");assert.equal(graph[0].target,"pc");assert.deepEqual(graph[0].request.modifiers,["users"])
        const flags=request_flags(graph[0].request,parsed);assert.equal(flags.users,undefined)
        assert.deepEqual(policy_from_flags({owners:["owner"]},flags),words.includes("--set-member")?{owners:["owner"],members:{"eva@example.com":"rwx"}}:{owners:["owner"]})
    }
    assert.throws(()=>policy_from_flags({owners:["owner"]},{set_member:"reader:r"}),/member_root/)
})
