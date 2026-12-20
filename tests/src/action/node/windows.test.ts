import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,existsSync,rmSync,copyFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {spawn,execFile} from "node:child_process"
import {promisify,parseEnv} from "node:util"
import {windows_task_script,windows_runtime_arguments,write_windows_runtime,windows_control_script,manage_windows_node,start_windows_node} from "../../../../src/action/node/windows.ts"
import {validate_nodes,type Node_Config} from "../../../../shared/nodes.ts"
import {resolve_config} from "../../../../shared/config.ts"
const execute=promisify(execFile)
const node:Node_Config={id:'pc',roles:['api','browser','editor'],deployment:{platform:'win32',method:'script',directory:'D:/Jazu Source',site_directory:'D:/Owner Site',branch:'staging',service:'jazu-pc',service_scope:'user',init:'task-scheduler',http_port:8790}}
test('Windows deployment validation and task arguments preserve paths and interactive ownership',()=>{
    validate_nodes([node])
    const runner='D:/Owner Site/.server/nodes/pc/runner.cjs',script=windows_task_script(node,runner)
    assert(script.includes('-LogonType Interactive'));assert(script.includes('-RunLevel Limited'))
    assert(script.includes('-AtLogOn'));assert(script.includes('-WindowStyle Hidden'));assert(script.includes('IgnoreNew'))
    assert(!script.includes('Password'));assert(windows_runtime_arguments(node).includes('--env'))
    assert.throws(()=>validate_nodes([{...node,deployment:{...node.deployment!,directory:'D:/../escape'}}]),/Windows/)
    assert.throws(()=>validate_nodes([{...node,deployment:{...node.deployment!,method:'container'}}]),/Windows/)
})

test('Windows controls stop an orphan task launcher only after checking its installation',()=>{
    for(const start of [true,false]){
        const script=windows_control_script(node,start)
        assert(script.includes('Stop-ScheduledTask -InputObject $task'))
        assert(script.indexOf('Description -ne')<script.indexOf('Stop-ScheduledTask'))
        assert.equal(script.includes('Start-ScheduledTask'),start)
        assert(!script.includes('Enable-ScheduledTask'))
        assert(script.indexOf('ExecutablePath -ne')<script.indexOf('& taskkill.exe'))
        assert(script.indexOf('CommandLine -notmatch')<script.indexOf('& taskkill.exe'))
        assert(!script.includes('-lt 100'));assert(script.includes('-lt 5'))
    }
})

test('an unavailable supervisor pipe still permits scoped recovery and log viewing',{skip:process.platform!=='win32'},async t=>{
    const root=mkdtempSync(join(tmpdir(),'jazu-win-control-')),state=join(root,'.server/nodes/pc')
    t.after(()=>rmSync(root,{recursive:true,force:true}));t.mock.method(process,'cwd',()=>root)
    const selected={...node,roles:[],deployment:{...node.deployment!,directory:root,site_directory:root}}
    mkdirSync(state,{recursive:true});writeFileSync(join(state,'config.json'),'{}');writeFileSync(join(state,'node.env'),'');writeFileSync(join(state,'node.log'),'startup marker\n');writeFileSync(join(root,'package.json'),'{"version":"0.12.0"}')
    let recovered=false
    const run=async(file:string,args:string[])=>{
        if(file===process.execPath){if(args.at(-1)==='stop')throw Error('unavailable');return recovered?'{"active":true}':Promise.reject(Error('unavailable'))}
        if(file==='powershell.exe'){
            const script=Buffer.from(args.at(-1)!,'base64').toString('utf16le')
            if(script.includes('Start-ScheduledTask')){assert(script.includes('Description -ne'));recovered=true;return ''}
            return 'Running'
        }
        if(file==='git')return args[0]==='branch'?'staging':'a'.repeat(40)
        throw Error('Unexpected command')
    }
    const status=await manage_windows_node(selected,'logs',false,run)
    assert.equal(status.active,true);assert.equal(status.active_known,true);assert.equal(status.logs,'startup marker')
    await start_windows_node(selected,run);assert(recovered)
})

test('PID recovery rejects another executable or runner command before terminating a tree',{skip:process.platform!=='win32'},async t=>{
    const root=mkdtempSync(join(tmpdir(),'jazu-win-pid-')),state=join(root,'.server/nodes/pc')
    t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(state,{recursive:true});writeFileSync(join(state,'runner.lock'),'12345')
    const selected={...node,deployment:{...node.deployment!,directory:root,site_directory:root}},runner=join(state,'runner.cjs')
    const script=windows_control_script(selected,true),description=/\$task.Description -ne ('[^']*')/.exec(script)![1]
    const literal=(text:string)=>"'"+text.replace(/'/g,"''")+"'"
    for(const kind of ['matching','wrong-executable','wrong-command']){
        const program=`$calls=[System.Collections.Generic.List[string]]::new()
function Get-ScheduledTask { [pscustomobject]@{Description=${description};State='Ready'} }
function Stop-ScheduledTask { throw 'Unexpected stop of ready task' }
function Start-ScheduledTask { $calls.Add('start') }
function Get-CimInstance { [pscustomobject]@{ExecutablePath=${literal(kind==='wrong-executable'?'C:/foreign.exe':process.execPath)};CommandLine=${literal('"'+process.execPath+'" "'+(kind==='wrong-command'?join(root,'foreign.cjs'):runner)+'"')} } }
function taskkill.exe { $calls.Add('kill');$global:LASTEXITCODE=0 }
try { ${script}\n'accepted' } catch { 'rejected' }
$calls -join ','`
        const result=await execute('powershell.exe',['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand',Buffer.from(program,'utf16le').toString('base64')],{windowsHide:true,timeout:20000})
        if(kind==='matching'){assert.match(result.stdout,/accepted/);assert.match(result.stdout,/kill,start/)}
        else {assert.match(result.stdout,/rejected/);assert.doesNotMatch(result.stdout,/kill|start/)}
    }
})

test('Windows readiness cannot be satisfied by the previous checkout commit',{skip:process.platform!=='win32'},async t=>{
    const root=mkdtempSync(join(tmpdir(),'jazu-win-readiness-')),state=join(root,'.server/nodes/pc')
    t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(state,{recursive:true})
    writeFileSync(join(state,'node.env'),'ORIGIN_HMAC_SECRET='+'b'.repeat(32))
    const expected='a'.repeat(40),selected={...node,roles:['api'],deployment:{...node.deployment!,directory:root,site_directory:root,health_url:'http://127.0.0.1:8790/health'}}
    let probes=0
    t.mock.method(globalThis,'fetch',async()=>Response.json({id:'pc',roles:['api'],ready:true,commit:++probes===1?'c'.repeat(40):expected}))
    const run=async(file:string)=>file==='git'?expected:'{}'
    await start_windows_node(selected,run);assert.equal(probes,2)
})
test('Windows runtime scopes credentials, reuses its files, and refuses outside runner edits',{skip:process.platform!=='win32'},async t=>{
    const root=mkdtempSync(join(tmpdir(),'jazu-win-runtime-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
    const selected={...node,deployment:{...node.deployment!,directory:root,site_directory:root}}
    const state=join(root,'.server/nodes/pc'),calls:string[]=[]
    const run=async(file:string,args:string[])=>{calls.push(file);assert.equal(file,'powershell.exe');const source=Buffer.from(args.at(-1)!,'base64').toString('utf16le');assert(!source.includes('synthetic-secret'));if(source.includes('icacls.exe'))assert(source.includes("('*'+$sid+':(OI)(CI)F')"));return ''}
    const env={SERVER_AGENT_SECRET:'a'.repeat(32),ORIGIN_HMAC_SECRET:'b'.repeat(32),CLOUDFLARE_API_TOKEN:'synthetic-secret',SERVER_SSH_OTHER:'private-other'}
    const cfg=resolve_config({servers:[selected]})
    await write_windows_runtime(selected,cfg,env,run)
    const contents=readFileSync(join(state,'node.env'),'utf8'),values=parseEnv(contents)
    assert.equal(values.JAZU_NODE_ID,'pc');assert.equal(values.JAZU_HTTP_PORT,'8790')
    assert(!contents.includes('synthetic-secret'));assert(!contents.includes('private-other'))
    await write_windows_runtime(selected,cfg,env,run)
    assert.equal(calls.length,4)
    writeFileSync(join(state,'runner.cjs'),'outside edit')
    await assert.rejects(write_windows_runtime(selected,cfg,env,run),/outside edits/)
})
test('supervisor starts real children, reports status, rejects duplicates, and stops the process tree',async t=>{
    const root=mkdtempSync(join(tmpdir(),'jazu-win-supervisor-')),runner=join(root,'runner.cjs'),pidfile=join(root,'child.pid')
    copyFileSync(new URL('../../../../src/action/node/windows_runner.cjs',import.meta.url),runner)
    writeFileSync(join(root,'runtime.json'),JSON.stringify({executable:process.execPath,args:['-e',`require('fs').writeFileSync(${JSON.stringify(pidfile)},String(process.pid));console.error('supervisor-stderr-fixture');setInterval(()=>{},1000)`],root}))
    const child=spawn(process.execPath,[runner],{stdio:['ignore','pipe','pipe'],windowsHide:true})
    let output='';child.stderr.on('data',bytes=>output+=bytes)
    t.after(async()=>{try{await execute(process.execPath,[runner,'stop'],{timeout:40000,windowsHide:true})}catch{};if(child.exitCode===null){if(process.platform==='win32')await execute('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true}).catch(()=>{});else child.kill()};rmSync(root,{recursive:true,force:true})})
    for(let i=0;i<100&&!existsSync(pidfile);i++)await new Promise(resolve=>setTimeout(resolve,50))
    assert(existsSync(pidfile),output)
    for(let i=0;i<40&&!readFileSync(join(root,'node.log'),'utf8').includes('supervisor-stderr-fixture');i++)await new Promise(resolve=>setTimeout(resolve,50))
    assert(readFileSync(join(root,'node.log'),'utf8').includes('supervisor-stderr-fixture'))
    const status=await execute(process.execPath,[runner,'status'],{windowsHide:true});assert.equal(JSON.parse(status.stdout).active,true)
    await assert.rejects(execute(process.execPath,[runner],{timeout:5000,windowsHide:true}))
    const pid=Number(readFileSync(pidfile,'utf8'))
    await execute(process.execPath,[runner,'stop'],{timeout:40000,windowsHide:true})
    for(let i=0;i<100&&child.exitCode===null;i++)await new Promise(resolve=>setTimeout(resolve,50))
    assert.equal(child.exitCode,0,output);assert.throws(()=>process.kill(pid,0));assert(!existsSync(join(root,'control.json')))
    assert.equal(JSON.parse((await execute(process.execPath,[runner,'status'],{windowsHide:true})).stdout).active,false)
})
