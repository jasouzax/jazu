import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,rmSync} from "node:fs"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {guest_files} from "../../../../src/server/link/guest_files.ts"
test("guest file reads stay within the explicit share and reject writes, traversal and symlinks",async t=>{
    const root=mkdtempSync(join(tmpdir(),"jazu-guest-files-")),shared=join(root,"shared"),private_dir=join(root,"private")
    t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(shared);mkdirSync(private_dir);writeFileSync(join(shared,"public.txt"),"public bytes");writeFileSync(join(private_dir,"secret.txt"),"private bytes")
    const scope={root:shared,read_only:true as const}
    const list=await guest_files(root,scope,{op:"list",path:"/"});assert.equal(list.op,"list");if(list.op==="list")assert.deepEqual(list.entries.map(entry=>entry.name),["public.txt"])
    const stat=await guest_files(root,scope,{op:"stat",path:"/public.txt"});if(stat.op==="stat")assert.equal(stat.stat.writable,false)
    const read=await guest_files(root,scope,{op:"read",path:"/public.txt",offset:0,length:100});if(read.op==="read")assert.equal(Buffer.from(read.data,"base64").toString(),"public bytes")
    await assert.rejects(guest_files(root,scope,{op:"read",path:"/../private/secret.txt",offset:0,length:100}))
    await assert.rejects(guest_files(root,scope,{op:"write",path:"/new.txt",offset:0,data:"a"}))
    symlinkSync(private_dir,join(shared,"escape"),process.platform==="win32"?"junction":"dir")
    await assert.rejects(guest_files(root,scope,{op:"read",path:"/escape/secret.txt",offset:0,length:100}),/Outside/)
    const member={root:shared,permissions:{read:false,write:true}}
    assert.equal((await guest_files(root,member,{op:"write",path:"/new.txt",offset:0,data:Buffer.from("member").toString("base64"),truncate:true})).op,"write")
    await assert.rejects(guest_files(root,member,{op:"read",path:"/public.txt",offset:0,length:100}),{code:"EACCES"})
    await assert.rejects(guest_files(root,member,{op:"rename",path:"/new.txt",to:"/../private/secret.txt"}),{code:"EACCES"})
})
