/* Guest paths are virtual beneath one explicit directory; the native boundary checks symlinks. */
import { resolve, join, parse } from "node:path"
import { confine, handle_fs, Fs_Error } from "../../../shared/host/fs.ts"
import type { Fs_Request, Fs_Result } from "../../../shared/protocol/wire.ts"
import type { Host_Fs } from "../../../shared/host/computer.ts"
export async function guest_files(root:string,scope:{root:string,read_only:true},request:Fs_Request,host?:Host_Fs):Promise<Fs_Result>{
    if(!["read","list","stat"].includes(request.op)||typeof request.path!=="string"||!request.path.startsWith("/")||/[\\\x00-\x1f]/.test(request.path)||request.path.split("/").some(part=>part===".."||part==="."))throw new Fs_Error("EACCES","Read-only shared directory")
    const boundary=host?.layout.kind==="computer"?parse(scope.root).root:host?.layout.root??root
    const shared=await confine(boundary,scope.root)
    const path=join(shared,...request.path.split("/").filter(Boolean))
    const result=await handle_fs(resolve(shared),{...request,path})
    return result.op==="stat"?{...result,stat:{...result.stat,writable:false}}:result
}
