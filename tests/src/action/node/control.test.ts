import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,writeFileSync,rmSync} from "node:fs"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {control_host,host_logs,read_log,log_lines,capture_log_process,redact_log,controller_state,management_command} from "../../../../src/action/node/control.ts"
import type {Node_Config} from "../../../../shared/nodes.ts"
const node:Node_Config={id:"home",roles:["api"],deployment:{method:"script",directory:"/srv/home",branch:"master",service:"jazu-home"}}
test("controls use native init commands without source updates or startup changes",async()=>{
    for(const init of ["systemd","openrc","runit"] as const){
        let active=false;const calls:string[]=[]
        const run=async(file:string,args:string[])=>{const words=file==="sudo"?args.slice(1):[file,...args];calls.push(words.join(" "));if(words.includes("show"))return active?"active":"inactive";if(words[0]==="sv"&&words[1]==="status")return active?"run: node":"down: node";if(words[0]==="rc-service"&&words.at(-1)==="status"){if(!active)throw Object.assign(Error("stopped"),{exit_code:3});return "started"};if(words.includes("stop")||words.includes("down"))active=false;else active=true;return ""}
        const selected={...node,deployment:{...node.deployment!,init}}
        await control_host(selected,"start",run,"/");assert(active)
        const first=calls.length;await control_host(selected,"start",run,"/");assert.equal(calls.length,first+1)
        await control_host(selected,"restart",run,"/");assert(active)
        await control_host(selected,"stop",run,"/");assert(!active)
        assert(!calls.some(call=>/git|npm|enable|disable|cloud/.test(call)))
    }
})
test("container control targets the existing container and log collection includes stderr",async()=>{
    let active=false;const calls:string[]=[]
    const run=async(file:string,args:string[])=>{assert.equal(file,"docker");calls.push(args.join(" "));if(args[0]==="inspect")return String(active);if(args[0]==="logs")return "first\nsecond\n";active=args[0]!=="stop";return ""}
    const selected={...node,deployment:{...node.deployment!,method:"container" as const,container:"jazu-home"}}
    await control_host(selected,"start",run,"/");await control_host(selected,"stop",run,"/")
    assert(calls.includes("stop --time 30 jazu-home"));assert.equal(await host_logs(selected,1,run,"/"),"second")
    const text=await capture_log_process(process.execPath,["-e","console.log('stdout-marker');console.error('stderr-marker')"],process.cwd(),process.env)
    assert(text.includes("stdout-marker")&&text.includes("stderr-marker"))
})
test("logs read a bounded tail and reject arbitrary line-count arguments",t=>{
    const root=mkdtempSync(join(tmpdir(),"jazu-node-log-"));t.after(()=>rmSync(root,{recursive:true,force:true}))
    const file=join(root,"node.log");writeFileSync(file,"x".repeat(2*1024*1024)+"\nfirst\n日本語\nlast\n")
    assert.equal(read_log(file,2),"日本語\nlast")
    for(const value of [0,-1,1.5,1001,"--follow"])assert.throws(()=>log_lines(value),/integer/)
    assert.equal(log_lines(),80)
})

test("log views remove known connection credentials without changing other messages",()=>{
    const text=redact_log("connected private-connection-token public message",{SERVER_AGENT_SECRET:"private-connection-token"})
    assert.equal(text,"connected [redacted] public message")
})

test("unavailable controllers remain unknown and management processes have deadlines",async()=>{
    for(const selected of [node,{...node,deployment:{...node.deployment!,method:"container" as const,container:"jazu-home"}}]){
        assert.equal(await controller_state(selected,async()=>{throw Error("unavailable")},"/"),null)
        assert.equal(await controller_state(selected,async()=>"unexpected reply","/"),null)
    }
    await assert.rejects(management_command(150)(process.execPath,["-e","setInterval(()=>{},1000)"],process.cwd()),/timed out/)
})
