/* Guest paths are virtual beneath one explicit directory; the native boundary checks symlinks. */
import { parse } from "node:path"
import { confine } from "../../../shared/host/fs.ts"
import { scoped_fs } from "../../../shared/host/scoped_fs.ts"
import type { Fs_Request, Fs_Result,File_Scope } from "../../../shared/protocol/wire.ts"
import type { Host_Fs } from "../../../shared/host/computer.ts"
export async function guest_files(root:string,scope:File_Scope,request:Fs_Request,host?:Host_Fs):Promise<Fs_Result>{
    const boundary=host?.layout.kind==="computer"?parse(scope.root).root:host?.layout.root??root
    const shared=await confine(boundary,scope.root)
    return scoped_fs(shared,"permissions"in scope?scope.permissions:{read:true,write:false},request)
}
