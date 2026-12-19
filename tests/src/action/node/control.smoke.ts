/* Optional real Windows Task Scheduler test; all services and paths are isolated fixtures. */
import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,writeFileSync,readFileSync} from "node:fs"
import {join,resolve} from "node:path"
import {write_windows_runtime,manage_windows_node} from "../../../../src/action/node/windows.ts"
import {available_node_port} from "../../../../src/action/node/port.ts"
import {command} from "../../../../src/action/node/update.ts"
import {resolve_config} from "../../../../shared/config.ts"
import type {Node_Config} from "../../../../shared/nodes.ts"
test("real Windows controls start, stop and restart one task without changing startup, roles or source",{skip:process.platform!=="win32",timeout:90000},async()=>{
    const root=mkdtempSync(resolve('.cache/node-management-smoke-')),id='manage-smoke-'+Date.now(),port=await available_node_port(),task='jazu-'+id
    const node:Node_Config={id,roles:['api'],deployment:{platform:'win32',method:'script',directory:root,site_directory:root,branch:'fixture',service:task,service_scope:'user',init:'task-scheduler',http_port:port,health_url:'http://127.0.0.1:'+port+'/health'}}
    const run=async(file:string,args:string[],cwd:string,env?:NodeJS.ProcessEnv)=>file==='git'?args.includes('HEAD')?'a'.repeat(40):'fixture':command(file,args,cwd,env)
    const ps=(source:string)=>command('powershell.exe',['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand',Buffer.from("$ProgressPreference='SilentlyContinue';"+source,'utf16le').toString('base64')],root)
    const cwd=process.cwd();let installed=false
    try{
        writeFileSync(join(root,'package.json'),JSON.stringify({version:'0.12.0'}))
        await write_windows_runtime(node,resolve_config({servers:[node]}),{SERVER_AGENT_SECRET:'a'.repeat(32),ORIGIN_HMAC_SECRET:'b'.repeat(32)},run);installed=true
        const state=join(root,'.server/nodes',id),program=join(root,'service.cjs')
        writeFileSync(program,`const fs=require('fs');fs.writeFileSync(${JSON.stringify(join(root,'started.pid'))},String(process.pid));console.log('task-smoke-stdout');console.error('task-smoke-stderr');require('http').createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({id:${JSON.stringify(id)},roles:['api'],ready:true,commit:'${'a'.repeat(40)}'}))}).listen(${port},'127.0.0.1');`)
        writeFileSync(join(state,'runtime.json'),JSON.stringify({executable:process.execPath,args:[program],root}))
        const before=readFileSync(join(state,'config.json'),'utf8'),env=readFileSync(join(state,'node.env'),'utf8')
        process.chdir(root)
        assert((await manage_windows_node(node,'start',false,run)).active)
        const first=readFileSync(join(root,'started.pid'),'utf8')
        await manage_windows_node(node,'start',false,run);assert.equal(readFileSync(join(root,'started.pid'),'utf8'),first)
        const logs=(await manage_windows_node(node,'logs',false,run,10)).logs!;assert(logs.includes('task-smoke-stdout')&&logs.includes('task-smoke-stderr'))
        assert(!(await manage_windows_node(node,'stop',false,run)).active)
        assert.equal((await ps(`(Get-ScheduledTask -TaskName '${task}').Settings.Enabled`)).trim(),'True')
        assert((await manage_windows_node(node,'start',false,run)).active)
        await manage_windows_node(node,'restart',false,run);assert.notEqual(readFileSync(join(root,'started.pid'),'utf8'),first)
        assert.equal(readFileSync(join(state,'config.json'),'utf8'),before);assert.equal(readFileSync(join(state,'node.env'),'utf8'),env)
    }finally{process.chdir(cwd);if(installed){await command(process.execPath,[join(root,'.server/nodes',id,'runner.cjs'),'stop'],root).catch(()=>{});await ps(`Unregister-ScheduledTask -TaskName '${task}' -Confirm:$false`).catch(()=>{})}}
})
