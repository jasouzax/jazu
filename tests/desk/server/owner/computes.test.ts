import { test } from "node:test"
import assert from "node:assert/strict"
import { Server_Computes } from "../../../../desk/server/owner/computes.ts"
import type { dir_handle } from "../../../../desk/fs/opfs.ts"

test("read grants advertise no sessions and replace writable handles on downgrade",()=>{
    const modes:{sessions?:boolean,readonly?:boolean}[]=[],released:string[]=[]
    const entries=new Server_Computes((id,_name,_handle,sessions,readonly)=>{modes.push({sessions,readonly});return()=>{released.push(id)}},(_id,readonly)=>({kind:"directory",name:readonly?"shared":"root"}) as dir_handle)
    entries.update([{id:"pc",roles:["browser"],access:"control"}]);entries.update([{id:"pc",roles:["browser"],access:"read"}])
    assert.deepEqual(modes,[{sessions:true,readonly:false},{sessions:false,readonly:true}]);assert.deepEqual(released,["server-pc"])
    entries.close()
})

test("write permission makes files writable without exposing sessions or terminals",()=>{
    const modes:any[]=[],entries=new Server_Computes((_id,_name,_handle,sessions,readonly)=>{modes.push({sessions,readonly});return()=>{}},()=>({kind:"directory",name:"root"})as dir_handle)
    entries.update([{id:"pc",roles:["api","browser"],access:"write"}]);assert.deepEqual(modes,[{sessions:false,readonly:false}]);entries.close()
})

test("declared servers replace the legacy entry, retain pinned roots and disappear on owner teardown", () => {
    const active = new Map<string, dir_handle>(), released: string[] = [], requested: string[] = []
    const handles = new Map(["personal", "office"].map(id => [id, { kind: "directory", name: id } as dir_handle]))
    const entries = new Server_Computes((id, name, handle) => { active.set(id, handle); return () => { released.push(id); active.delete(id) } }, id => { requested.push(id); return handles.get(id)! })
    entries.legacy(handles.get("personal")!)
    assert(active.has("personal-server"))
    entries.update([{ id: "personal" }, { id: "office" }, { id: "../invalid" }])
    assert.deepEqual([...active.keys()], ["server-personal", "server-office"])
    assert.equal(active.get("server-office"), handles.get("office"))
    entries.update([{ id: "office" }, { id: "personal" }])
    assert.deepEqual(requested, ["personal", "office"], "updates must preserve roots and loaded file state")
    entries.update([{ id: "office" }]); assert(!active.has("server-personal"))
    entries.update([]); assert.equal(active.size, 0)
    entries.legacy(handles.get("personal")!); assert.equal(active.size, 0, "an explicit empty list never reintroduces a legacy server")
    entries.update([{ id: "office" }]); entries.close(); entries.close()
    assert.equal(active.size, 0)
    entries.update([{ id: "personal" }]); entries.legacy(handles.get("personal")!)
    assert.equal(active.size, 0, "late messages cannot restore entries after logout")
    assert.deepEqual(released, ["personal-server", "server-personal", "server-office", "server-office"])
})
