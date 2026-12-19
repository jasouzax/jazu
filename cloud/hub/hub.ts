import { registration, node_id } from "../../shared/protocol/nodes.ts"
import { roles as role_definitions } from "../../shared/protocol/role.ts"
/*
 * Server_Hub: the one Durable Object ("main") between the Pi agent and the owner's pages.
 *
 * Entities
 *   Server_Hub    hibernating WebSocket hub: relays pages <-> agent, keeps the endpoint map and the public snapshot, serves gateway calls
 *   Hub_Deps      the two platform calls tests replace (making a socket pair, answering 101)
 *
 * Responsibilities
 *   The Worker authenticated every request before it reached here and says who it is in `x-jazu-role` (agent | owner); nothing else can reach this object.
 *   Free-tier budget: heartbeats are auto-answered (the object never wakes for them); frames are relayed as received (no re-encoding) except that
 *   a page's text frame gets `peer` added; the endpoint map and snapshot are written only when they change.
 *   Pages learn nothing about endpoints: an unknown name and a private name asked by a stranger answer the same 404.
 * Limits
 *   At most 32 registered nodes, rejecting duplicate identities and exclusive-role conflicts. Signed-in tabs and guest tabs have separate bounded allowances. Imports no `cloudflare:workers` code, so Node tests can load it.
 */
import { agent_direct_types, agent_message_types, api_body_limit, api_name_pattern, client_message_types, parse_message, reserved_api_names } from "../../shared/protocol/wire.ts"
import type { Api_Answer, Api_Info, Public_Status } from "../../shared/protocol/wire.ts"
import { api_error } from "../security/headers.ts"
import { Rate_Limit } from "./limits.ts"
import { Public_Renderer, type Render_Env } from "../render/status.ts"
import { erase_client_homes } from "../api/work/files.ts"
import type { Work_Env } from "../api/work.ts"
import { Api_Registry } from "./api_registry.ts"
import { socket_actor, permitted_node, any_compute, compute_policies } from "../api/node_access.ts"
import type { Compute_Actor, Compute_Access } from "../../shared/node_access.ts"
import { node_access, node_rights } from "../../shared/node_access.ts"
import { filesystem_allowed } from "../../shared/resource_access.ts"
import { auth_hash } from "../api/auth.ts"

type Attachment = { platform?: string, tab?: string, peer?: string, watching?: boolean, subject?: string, session?: string, node?: string, roles?: string[], registration?: string, connected_at?: number, mounts_revision?: string, apis?: Api_Info[], access?:Compute_Access, guest_files?:boolean, scoped_files?:boolean, policy_revision?:string }
type Socket = WebSocket & { serializeAttachment(value: unknown): void, deserializeAttachment(): Attachment | null }
type State = {
    waitUntil?(promise: Promise<unknown>): void
    acceptWebSocket(ws: WebSocket, tags?: string[]): void
    getWebSockets(tag?: string): Socket[]
    setWebSocketAutoResponse(value: unknown): void
    getWebSocketAutoResponseTimestamp?(ws: WebSocket): Date | null
    storage: { get<T>(key: string): Promise<T | undefined>, put(key: string, value: unknown): Promise<void>, delete(key: string): Promise<unknown> }
}
export type Hub_Deps = { make_pair?: () => [WebSocket, WebSocket], upgrade?: (client: WebSocket) => Response, now?: () => number }
type Snapshot = { text: string, taken_at: number }
type Waiting<Value> = { resolve: (value: Value) => void, timer: ReturnType<typeof setTimeout>, agent?: Socket }
export type Gateway_Call = { name: string, method: string, path: string, query: Record<string, string | string[]>, headers: Record<string, string>, body: string, ip: string, owner: boolean }

export const snapshot_max_age = 60_000
export const agent_lease_ms = 120_000
export const max_owners = 4
const call_timeout = 35_000
const snapshot_timeout = 10_000
const reserved = new Set<string>(reserved_api_names)

function send(ws: WebSocket, data: string | ArrayBuffer | Uint8Array): boolean {
    if (ws.readyState !== 1) return false
    try { ws.send(data as string); return true } catch { try { ws.close(1011, "Connection lost") } catch { /* already closed */ } return false }
}

export class Server_Hub {
    #apis: Api_Info[] | null = null
    readonly #node_apis = new Map<string, Api_Info[]>()
    #hydrating: Promise<void> | null = null
    #snapshot: Snapshot | null | undefined
    #refreshing: Promise<Snapshot | null> | null = null
    #next_id = 1
    readonly #calls = new Map<number, Waiting<Api_Answer | null>>()
    readonly #snapshots = new Map<number, Waiting<Snapshot | null>>()
    readonly #limit = new Rate_Limit({ per_key: 30, total: 300 })
    readonly #renderer: Public_Renderer
    readonly #custom_apis: Api_Registry
    readonly #actors=new Map<Socket,{actor:Compute_Actor|null,expires:number}>()
    readonly #actor_reads=new Map<Socket,Promise<void>>()
    readonly #policy_revisions=new Map<string,{text:string,hash:Promise<string>}>()
    #authorization_revision=0

    constructor(private ctx: State, private env: Render_Env & Work_Env & { NODE_ORIGINS?: string }, private deps: Hub_Deps = {}) {
        this.#renderer = new Public_Renderer(ctx.storage, env, fetch, deps.now)
        this.#custom_apis = new Api_Registry(ctx.storage, env)
        const Pair = (globalThis as { WebSocketRequestResponsePair?: new (request: string, response: string) => unknown }).WebSocketRequestResponsePair
        if (Pair) this.ctx.setWebSocketAutoResponse(new Pair("ping", "pong"))
    }

    // ---- entry ------------------------------------------------------------------------------------------------------------------------

    async fetch(request: Request): Promise<Response> {
        await this.#expire_agents()
        await this.#refresh_owners()
        await this.#hydrate()
        const path = new URL(request.url).pathname
        const role = request.headers.get("x-jazu-role")
        if (path === "/api/_/api-registry") return this.#custom_apis.register(request)
        if (path.startsWith("/api-owner/") && role === "worker" && request.method === "GET") return this.#custom_apis.owner(path.slice("/api-owner/".length))
        if (this.env.DB && this.ctx.waitUntil && (path === "/connect-agent" && role === "agent" || path === "/status" && role === "worker")) this.ctx.waitUntil(erase_client_homes(this.env).catch(() => {}))
        if (path === "/render/server" && request.method === "GET" && role === "worker") {
            const rendered = await this.#renderer.render()
            return rendered ? Response.json(rendered) : api_error("origin_unavailable", "Public server snapshot unavailable", 503)
        }
        if (path.startsWith("/nodes/") && request.method === "GET" && role === "owner") {
            const id = path.slice("/nodes/".length), agent = this.#agent(id)
            if (!node_id(id)) return api_error("invalid_node", "Invalid node", 400)
            if (!agent) return api_error("node_offline", "The selected node is offline", 503)
            const registration = agent.deserializeAttachment()?.registration
            return Response.json({ id, mounts: registration ? await this.ctx.storage.get(`node-mounts:${registration}`) ?? {} : {} }, { headers: { "cache-control": "no-store" } })
        }
        if (path === "/connect-agent" && role === "agent") return this.#connect_agent(request)
        if (path === "/connect-compute" && role === "compute") return this.env.NODE_ACCESS===undefined?api_error("server_unconfigured","Compute policies are not configured",503):this.#connect_owner(request)
        if (path === "/connect-owner" && role === "owner") return this.#connect_owner(request)
        if (path === "/revoke-owner" && role === "worker" && request.method === "POST") return this.#revoke_owner(request)
        if(path==="/revoke-computes"&&role==="worker"&&request.method==="POST"){
            this.#authorization_revision++
            for(const socket of this.#owners()){socket.close(1008,"Resource permissions changed");await this.webSocketClose(socket)}
            return Response.json({revoked:true})
        }
        if (path === "/status" && request.method === "GET") return Response.json(await this.#status(), { headers: { "cache-control": "no-store" } })
        if (path === "/call" && request.method === "POST" && role === "gateway") return this.#gateway(await request.json() as Gateway_Call)
        return api_error("not_found", "Unknown route", 404)
    }

    #upgrade(): { client: WebSocket, server: WebSocket } {
        const [client, server] = this.deps.make_pair?.() ?? Object.values(new (globalThis as unknown as { WebSocketPair: new () => Record<string, WebSocket> }).WebSocketPair()) as [WebSocket, WebSocket]
        return { client, server }
    }

    #respond(client: WebSocket): Response {
        return this.deps.upgrade?.(client) ?? new Response(null, { status: 101, webSocket: client } as ResponseInit)
    }

    #agents(): Socket[] { return this.ctx.getWebSockets("agent").filter(ws => ws.readyState === 1).sort((a, b) => this.#identity(a).localeCompare(this.#identity(b))) }
    async #expire_agents(): Promise<void> {
        if (!this.ctx.getWebSocketAutoResponseTimestamp) return
        for (const ws of this.ctx.getWebSockets("agent")) {
            if (ws.readyState !== 1) continue
            const heartbeat = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime()
            const connected = ws.deserializeAttachment()?.connected_at
            const last_seen = Math.max(Number.isFinite(heartbeat) ? heartbeat! : 0, Number.isFinite(connected) ? connected! : 0)
            // Legacy sockets without a timestamp cannot be proved stale.
            if (!last_seen || this.#now() - last_seen <= agent_lease_ms) continue
            ws.close(1001, "Node heartbeat expired")
            await this.webSocketClose(ws)
        }
    }
    #identity(ws: Socket): string { return ws.deserializeAttachment()?.node ?? "personal" }
    #agent(id?: string): Socket | undefined { return this.#agents().find(ws => !id || this.#identity(ws) === id) }
    #permission(ws:Socket,id:string):Compute_Access|null{
        if(this.env.NODE_ACCESS===undefined)return "control"
        const cached=this.#actors.get(ws)
        if(!cached)return null
        try{
            const permission=permitted_node(this.env,id,cached.actor),agent=this.#agent(id),rights=node_rights(this.#policy(ws,id),cached.actor)
            const scoped=rights.read||rights.write||rights.execute
            return permission&&permission!=="control"&&agent&&!(scoped?agent.deserializeAttachment()?.scoped_files:agent.deserializeAttachment()?.guest_files)?null:permission
        }catch{return null}
    }
    async #refresh_owners():Promise<void>{
        if(this.env.NODE_ACCESS===undefined)return
        await Promise.all(this.#owners().map(async ws=>{
            const metadata=ws.deserializeAttachment()!
            try{
                if((this.#actors.get(ws)?.expires??0)<=this.#now()){
                    let pending=this.#actor_reads.get(ws)
                    if(!pending){
                        pending=socket_actor(metadata.session,metadata.subject,this.env).then(actor=>{if(ws.readyState===1)this.#actors.set(ws,{actor,expires:this.#now()+5000})}).finally(()=>this.#actor_reads.delete(ws))
                        this.#actor_reads.set(ws,pending)
                    }
                    await pending
                    if(ws.readyState!==1)return
                }
                const selected=this.#selected(ws),permission=selected?this.#permission(ws,selected):null
                if(selected&&!permission||metadata.access&&permission!==metadata.access||!selected&&!any_compute(this.env,this.#actors.get(ws)!.actor))throw Error("Compute permission changed")
                const revision=selected?await this.#policy_revision(selected,ws):undefined
                if(metadata.policy_revision&&metadata.policy_revision!==revision||selected&&metadata.access===undefined&&metadata.session)throw Error("Compute policy changed")
                if(permission&&(metadata.access!==permission||metadata.policy_revision!==revision))ws.serializeAttachment({...metadata,access:permission,policy_revision:revision})
            }catch{ws.close(1008,"Compute authorization changed");await this.webSocketClose(ws)}
        }))
    }
    #policy(ws:Socket,id:string){const policies=this.#actors.get(ws)?.actor?.policies??compute_policies(this.env);return Object.hasOwn(policies,id)?policies[id]:node_access()}
    #policy_revision(id:string,ws:Socket):Promise<string>{
        const text=JSON.stringify(this.#policy(ws,id))
        let cached=this.#policy_revisions.get(id)
        if(cached?.text!==text){cached={text,hash:auth_hash(text)};this.#policy_revisions.set(id,cached)}
        return cached.hash
    }
    #selected(ws: Socket): string | undefined { return ws.deserializeAttachment()?.node ?? this.#agents().map(ws => this.#identity(ws)).find(id=>this.#permission(ws,id)) }
    #registry(owner:Socket): object[] { return this.#agents().filter(ws=>this.#permission(owner,this.#identity(ws))).map(ws => {
        const access=this.#permission(owner,this.#identity(ws))!
        return { id: this.#identity(ws), roles: access!=="control"?[]:ws.deserializeAttachment()?.roles ?? [], ...(access==="control"?{platform: ws.deserializeAttachment()?.platform, mounts_revision: ws.deserializeAttachment()?.mounts_revision, apis: this.#apis_for(ws)}:{}), online: true,...(this.env.NODE_ACCESS!==undefined?{access}:{}) }
    }) }
    #registry_changed(): void {
        for (const owner of this.#owners()) if (!owner.deserializeAttachment()?.node) {
            const id=this.#selected(owner)
            if(id)owner.serializeAttachment({...owner.deserializeAttachment(),node:id,access:this.#permission(owner,id)??undefined})
        }
        for (const owner of this.#owners()) send(owner, JSON.stringify({ t: "servers", servers: this.#registry(owner), selected: this.#selected(owner) }))
    }

    #owners(): Socket[] { return this.ctx.getWebSockets("owner").filter(ws => ws.readyState === 1) }
    #now(): number { return this.deps.now?.() ?? Date.now() }

    #connect_agent(request: Request): Response {
        const selected = request.headers.get("x-jazu-roles")
        const node = registration(request.headers.get("x-jazu-node") || "personal", selected === "" ? [] : (selected ?? "repo,api,pipeline,browser").split(","))
        if (!node) return api_error("invalid_node", "Invalid node registration", 400)
        if (this.#agents().length >= 32) return api_error("too_many", "Too many registered nodes", 429)
        const duplicate = this.#agent(node.id)
        if (duplicate) return api_error("node_conflict", `Node ${node.id} is already connected`, 409)
        for (const role of role_definitions.filter(role => role.kind === "exclusive" && node.roles.includes(role.name))) {
            const holder = this.#agents().find(ws => ws.deserializeAttachment()?.roles?.includes(role.name))
            if (holder) return api_error("role_conflict", `Exclusive role ${role.name} is held by node ${this.#identity(holder)}`, 409)
        }
        const { client, server } = this.#upgrade()
        ;(server as Socket).serializeAttachment({ node: node.id, roles: node.roles, registration: crypto.randomUUID(), connected_at: this.#now() })
        this.ctx.acceptWebSocket(server, ["agent"])
        // Preserve the initial viewer notice before sending registry updates.
        this.#registry_changed()
        this.#viewers()
        this.#broadcast(JSON.stringify({ t: "status", online: true }), false, server as Socket)
        return this.#respond(client)
    }

    async #connect_owner(request: Request): Promise<Response> {
        const authorization_revision=this.#authorization_revision
        const tab = request.headers.get("x-jazu-tab") || undefined
        if (tab && !/^[a-f0-9]{32}$/.test(tab)) return api_error("invalid_tab", "Invalid page identity", 400)
        const guest=this.env.NODE_ACCESS!==undefined&&!request.headers.get("x-jazu-session")
        const peers=this.#owners().filter(ws=>this.env.NODE_ACCESS===undefined||Boolean(ws.deserializeAttachment()?.session)!==guest)
        const tabs = new Set(peers.map(ws => { const data = ws.deserializeAttachment(); return data?.tab || data?.peer }))
        if (this.#owners().length >= 256 || guest&&peers.length>=64 || (!tab || !tabs.has(tab)) && tabs.size >= (guest?8:max_owners)) return api_error("too_many", "Too many open pages", 429)
        let node = request.headers.get("x-jazu-node") || undefined
        if (node && !node_id(node)) return api_error("invalid_node", "Invalid node selection", 400)
        const { client, server } = this.#upgrade()
        const subject=request.headers.get("x-jazu-subject")??undefined,session=request.headers.get("x-jazu-session")??undefined
        if(this.env.NODE_ACCESS!==undefined){
            try{
                const actor=await socket_actor(session,subject,this.env)
                if(node?!permitted_node(this.env,node,actor):!any_compute(this.env,actor))return api_error("forbidden","Compute access denied",403)
                this.#actors.set(server as Socket,{actor,expires:this.#now()+5000})
                if(node&&!this.#permission(server as Socket,node)){this.#actors.delete(server as Socket);return api_error("forbidden","Node does not support this compute access",403)}
                node??=this.#agents().map(ws=>this.#identity(ws)).find(id=>this.#permission(server as Socket,id))
            }catch{this.#actors.delete(server as Socket);return api_error("forbidden","Compute access denied",403)}
        }else node??=this.#agent()?this.#identity(this.#agent()!):undefined
        const peer = crypto.randomUUID().replaceAll("-", "").slice(0, 12)
        ;(server as Socket).serializeAttachment({ peer, ...(tab ? { tab } : {}), watching: false, ...(node ? { node,access:this.#permission(server as Socket,node)??undefined,...(this.env.NODE_ACCESS!==undefined?{policy_revision:await this.#policy_revision(node,server as Socket)}:{}) } : {}), subject, session })
        if(this.env.NODE_ACCESS!==undefined&&authorization_revision!==this.#authorization_revision){this.#actors.delete(server as Socket);return api_error("forbidden","Compute authorization changed; reconnect",403)}
        this.ctx.acceptWebSocket(server, ["owner"])
        send(server, JSON.stringify({ t: "welcome", peer, node, online: Boolean(this.#agent(node)) }))
        send(server, JSON.stringify({ t: "servers", servers: this.#registry(server as Socket), selected: node }))
        this.#viewers()
        return this.#respond(client)
    }

    async #revoke_owner(request: Request): Promise<Response> {
        const data = await request.json() as { session?: string, subject?: string }
        if (data.session ? !/^[a-f0-9]{64}$/.test(data.session) : typeof data.subject !== "string" || !data.subject || data.subject.length > 255) return api_error("invalid_request", "Invalid owner session", 400)
        this.#authorization_revision++
        for (const socket of this.#owners()) {
            const owner = socket.deserializeAttachment()
            if (data.session ? owner?.session === data.session : owner?.subject === data.subject) socket.close(1008, "Session revoked")
        }
        return Response.json({ revoked: true })
    }

    #broadcast(frame: string | Uint8Array, only_watching = false, agent?: Socket): void {
        for (const ws of this.#owners()) if ((!agent || this.#selected(ws) === this.#identity(agent)) && (!agent||this.#permission(ws,this.#identity(agent))==="control") && (!only_watching || ws.deserializeAttachment()?.watching)) send(ws, frame)
    }

    #viewers(exclude?: WebSocket): void {
        for (const agent of this.#agents()) send(agent, JSON.stringify({ t: "viewers", count: this.#owners().filter(ws => ws !== exclude && this.#selected(ws) === this.#identity(agent)&&this.#permission(ws,this.#identity(agent))==="control").length }))
    }

    // ---- sockets ----------------------------------------------------------------------------------------------------------------------

    async webSocketMessage(ws: Socket, message: string | ArrayBuffer): Promise<void> {
        await this.#hydrate()
        await this.#refresh_owners()
        if (ws.readyState !== 1) return
        const is_agent = this.ctx.getWebSockets("agent").includes(ws)
        if (typeof message !== "string") {
            // Only the agent sends pictures and sound, and only to the pages that watch a window
            if (is_agent) this.#broadcast(new Uint8Array(message), true, ws)
            return
        }
        if (is_agent) await this.#from_agent(ws, message)
        else this.#from_owner(ws, message)
    }

    async #from_agent(ws: Socket, frame: string): Promise<void> {
        const message = parse_message(frame, new Set([...agent_message_types, ...agent_direct_types]))
        if (!message) return
        switch (message.t) {
            case "agent_hello":
                if (typeof message.platform === "string" && /^[a-z0-9-]{1,40}$/.test(message.platform)) { ws.serializeAttachment({ ...ws.deserializeAttachment(), platform: message.platform,guest_files:[1,2].includes(Number(message.compute_access_version)),scoped_files:message.compute_access_version===2 }); this.#registry_changed() }
                return
            case "node_mounts": return this.#set_mounts(ws, message.mounts)
            case "api_set": return this.#set_apis(ws, message.apis)
            case "api_res": if (this.#calls.get(Number(message.id))?.agent !== ws) return; return this.#settle(this.#calls, Number(message.id), message as unknown as Api_Answer)
            case "fastfetch_res": if (this.#snapshots.get(Number(message.id))?.agent !== ws) return; return this.#got_snapshot(Number(message.id), message)
        }
        const to = typeof message.to === "string" ? message.to : undefined
        if (to === undefined) return this.#broadcast(frame, false, ws)
        const target = this.#owners().find(ws => ws.deserializeAttachment()?.peer === to)
        if (target && this.#selected(target) === this.#identity(ws)) {
            if(this.#permission(target,this.#identity(ws))==="control")send(target,frame)
            else if(this.#permission(target,this.#identity(ws))&&["fs_ok","fs_err"].includes(message.t)){
                const result=message.result as {op?:string,stat?:object}|undefined
                const writable=node_rights(this.#policy(target,this.#identity(ws)),this.#actors.get(target)?.actor??null).write
                send(target,message.t==="fs_ok"&&result?.op==="stat"?JSON.stringify({...message,result:{...result,stat:{...result.stat,writable}}}):frame)
            }
        }
    }

    #from_owner(ws: Socket, frame: string): void {
        const attachment = ws.deserializeAttachment()
        const message = parse_message(frame, client_message_types)
        if (!attachment || !message) return
        const selected=this.#selected(ws),permission=selected?this.#permission(ws,selected):null
        const policy=selected?this.#policy(ws,selected):node_access(),rights=node_rights(policy,this.#actors.get(ws)?.actor??null),scoped=rights.read||rights.write||rights.execute
        const file_rights=scoped?rights:{read:!!permission&&policy.guest,write:false}
        if(permission!=="control"&&!(permission&&message.t==="fs"&&filesystem_allowed(file_rights,String(message.op)))){
            send(ws,JSON.stringify(message.t==="fs"?{t:"fs_err",id:Number(message.id),code:"EACCES",message:"This compute is read-only"}:{t:message.t.startsWith("pty_")?"pty_err":"auto_error",id:Number(message.id),path:"",message:"This compute is read-only"}));return
        }
        if (message.t === "feed_watch") ws.serializeAttachment({ ...attachment, watching: message.id !== null })
        const agent = this.#agent(this.#selected(ws))
        // `peer` comes last so a page cannot name another page
        if (agent) {
            const fs_scope=permission!=="control"?(scoped?{root:policy.member_root,permissions:{read:rights.read,write:rights.write}}:{root:policy.guest_root,read_only:true}):undefined
            send(agent, JSON.stringify({ ...message, peer: attachment.peer,fs_scope })); return
        }
        const id = Number(message.id)
        if (message.t === "fs") send(ws, JSON.stringify({ t: "fs_err", id, code: "EIO", message: "EIO: the server is offline" }))
        else if (message.t === "pty_open") send(ws, JSON.stringify({ t: "pty_err", id, message: "The server is offline" }))
    }

    async webSocketClose(ws: Socket): Promise<void> {
        this.#actors.delete(ws)
        await this.#hydrate()
        const attachment = ws.deserializeAttachment()
        if (attachment?.peer) {
            const agent = this.#agent(this.#selected(ws))
            if (agent) send(agent, JSON.stringify({ t: "peer_gone", peer: attachment.peer }))
            this.#viewers(ws)
            return
        }
        const registration = attachment?.registration
        if (registration) { this.#node_apis.delete(registration); await this.ctx.storage.delete(`node-apis:${registration}`); await this.ctx.storage.delete(`node-mounts:${registration}`) }
        for (const map of [this.#calls, this.#snapshots] as Map<number, Waiting<null>>[]) for (const [id, pending] of map) if (pending.agent === ws) this.#settle(map, id, null)
        this.#broadcast(JSON.stringify({ t: "status", online: false }), false, ws)
        this.#registry_changed()
        this.#viewers()
        if (this.#agent()) { await this.#aggregate_apis(); return }
        this.#broadcast(JSON.stringify({ t: "status", online: false }))
        for (const map of [this.#calls, this.#snapshots] as Map<number, Waiting<null>>[]) for (const id of [...map.keys()]) this.#settle(map, id, null)
        this.#apis = []
        await this.ctx.storage.delete("apis")
    }

    async webSocketError(ws: Socket): Promise<void> {
        try { ws.close(1011, "Error") } catch { /* already closed */ }
        await this.webSocketClose(ws)
    }

    #settle<Value>(map: Map<number, Waiting<Value | null>>, id: number, value: Value | null): void {
        const waiting = map.get(id)
        if (!waiting) return
        clearTimeout(waiting.timer)
        map.delete(id)
        waiting.resolve(value)
    }

    #wait<Value>(map: Map<number, Waiting<Value | null>>, id: number, ms: number, agent: Socket): Promise<Value | null> {
        return new Promise(resolve => map.set(id, { resolve, agent, timer: setTimeout(() => this.#settle(map, id, null), ms) }))
    }

    // ---- endpoint map -----------------------------------------------------------------------------------------------------------------

    async #set_mounts(ws: Socket, value: unknown): Promise<void> {
        const metadata = ws.deserializeAttachment()
        if (!metadata?.registration || !metadata.roles?.includes("repo")) return
        if (!value || typeof value !== "object" || Array.isArray(value) || new TextEncoder().encode(JSON.stringify(value)).byteLength > 96000 || Object.entries(value).some(([key, path]) => !/^\/(?:srv\/projects\/[a-z0-9][a-z0-9-]{0,62}|home\/[a-z0-9_-]{1,32}_[a-f0-9]{10})$/.test(key) || typeof path !== "string" || path.length > 2048 || !/^(\/|[A-Za-z]:[\\\\/])/.test(path) || /[\0\r\n]/.test(path))) {
            send(ws, JSON.stringify({ t: "registration_error", message: "Invalid or oversized logical mount registration" })); return
        }
        const key = `node-mounts:${metadata.registration}`
        if (JSON.stringify(await this.ctx.storage.get(key)) === JSON.stringify(value)) return
        await this.ctx.storage.put(key, value)
        if (ws.readyState !== 1) { await this.ctx.storage.delete(key); return }
        ws.serializeAttachment({ ...ws.deserializeAttachment(), mounts_revision: crypto.randomUUID() })
        this.#registry_changed()
    }

    #apis_for(ws: Socket): Api_Info[] {
        const metadata = ws.deserializeAttachment()
        return metadata?.registration ? this.#node_apis.get(metadata.registration) ?? [] : metadata?.apis ?? []
    }

    async #hydrate(): Promise<void> {
        return this.#hydrating ??= Promise.all(this.#agents().map(async ws => {
            const id = ws.deserializeAttachment()?.registration
            if (id && !this.#node_apis.has(id)) {
                const apis = await this.ctx.storage.get<Api_Info[]>(`node-apis:${id}`) ?? []
                if (!this.#node_apis.has(id) && ws.readyState === 1) this.#node_apis.set(id, apis)
            }
        })).then(() => {}).finally(() => { this.#hydrating = null })
    }

    async #load_apis(): Promise<Api_Info[]> {
        return this.#apis ??= await this.ctx.storage.get<Api_Info[]>("apis") ?? []
    }

    async #set_apis(ws: Socket, value: unknown): Promise<void> {
        if (!Array.isArray(value) || value.length > 200) return
        const apis: Api_Info[] = []
        for (const item of value) {
            const name = (item as Api_Info)?.name
            if (typeof name !== "string" || !api_name_pattern.test(name) || reserved.has(name.toLowerCase()) || apis.some(known => known.name === name)) continue
            apis.push({ name, public: (item as Api_Info).public === true })
        }
        for (const api of apis) {
            const holder = this.#agents().find(other => other !== ws && this.#apis_for(other).some(known => known.name === api.name))
            if (holder) { send(ws, JSON.stringify({ t: "registration_error", message: `API ${api.name} is held by node ${this.#identity(holder)}` })); return }
        }
        const attachment = ws.deserializeAttachment()!, registration = attachment.registration ?? crypto.randomUUID()
        if (JSON.stringify(apis) === JSON.stringify(this.#apis_for(ws))) return
        this.#node_apis.set(registration, apis)
        await this.ctx.storage.put(`node-apis:${registration}`, apis)
        const { apis: _legacy, ...metadata } = attachment
        ws.serializeAttachment({ ...metadata, registration })
        this.#registry_changed()
        await this.#aggregate_apis()
    }

    async #aggregate_apis(): Promise<void> {
        const apis = this.#agents().flatMap(ws => this.#apis_for(ws)).filter((api, index, all) => all.findIndex(other => other.name === api.name) === index)
        if (JSON.stringify(apis) === JSON.stringify(await this.#load_apis())) return
        this.#apis = apis
        await this.ctx.storage.put("apis", apis)
    }

    async #gateway(call: Gateway_Call): Promise<Response> {
        const known = (await this.#load_apis()).find(api => api.name === call.name)
        // Unknown and private-for-strangers are the same answer, so visitors cannot list the endpoints
        if (!known || (!known.public && !call.owner)) return api_error("not_found", "Not found", 404)
        const agent = this.#agents().find(ws => this.#apis_for(ws).some(api => api.name === call.name && (api.public || call.owner)))
        if (!agent) return api_error("origin_offline", "The server is offline", 503)
        if (!call.owner) {
            const verdict = this.#limit.take(call.ip || "unknown", this.#now())
            if (!verdict.ok) return Response.json({ error: { code: "rate_limited", message: "Too many requests" } }, { status: 429, headers: { "retry-after": String(verdict.retry_after), "cache-control": "no-store" } })
        }
        if (typeof call.body !== "string" || call.body.length > api_body_limit * 4 / 3 + 4) return api_error("too_large", "The request body is too large", 413)
        const id = this.#next_id++
        const waiting = this.#wait(this.#calls, id, call_timeout, agent)
        if (!send(agent, JSON.stringify({ t: "api_req", id, name: call.name, method: call.method, path: call.path, query: call.query, headers: call.headers, body: call.body, ip: call.ip }))) {
            this.#settle(this.#calls, id, null)
            return api_error("origin_offline", "The server is offline", 503)
        }
        const answer = await waiting
        if (!answer) return api_error(this.#agent() ? "gateway_timeout" : "origin_offline", this.#agent() ? "The API did not answer in time" : "The server is offline", this.#agent() ? 504 : 503)
        return Response.json({ status: answer.status, headers: answer.headers, body: answer.body }, { headers: { "cache-control": "no-store" } })
    }

    // ---- public snapshot --------------------------------------------------------------------------------------------------------------

    async #status(): Promise<Omit<Public_Status, "owner">> {
        const online = Boolean(this.#agent())
        this.#snapshot ??= await this.ctx.storage.get<Snapshot>("snapshot") ?? null
        let snapshot = this.#snapshot
        if (online && (!snapshot || this.#now() - snapshot.taken_at >= snapshot_max_age)) snapshot = await this.#refresh() ?? snapshot
        return { online, snapshot, stale: !online || !snapshot || this.#now() - snapshot.taken_at >= snapshot_max_age * 2 }
    }

    // One request to the Pi at a time, however many visitors ask
    #refresh(): Promise<Snapshot | null> {
        return this.#refreshing ??= (async () => {
            const agent = this.#agent()
            if (!agent) return null
            const id = this.#next_id++
            const waiting = this.#wait(this.#snapshots, id, snapshot_timeout, agent)
            send(agent, JSON.stringify({ t: "fastfetch_req", id }))
            return waiting
        })().finally(() => { this.#refreshing = null })
    }

    async #got_snapshot(id: number, message: Record<string, unknown>): Promise<void> {
        if (typeof message.text !== "string" || message.text.length > 16_000) return this.#settle(this.#snapshots, id, null)
        const snapshot = { text: message.text, taken_at: this.#now() }
        this.#snapshot = snapshot
        await this.ctx.storage.put("snapshot", snapshot)
        this.#settle(this.#snapshots, id, snapshot)
    }
}
