/** Virtual LAN configuration. It controls peer mounts and browser resource access, not host OS networking. */
export type Router = { id: string, name: string, internet: boolean, gateway: string, mask: string }
export type Client = { router: string, ip: string }
export const default_router: Router = { id: "router-1", name: "Router 1", internet: true, gateway: "192.168.1.1", mask: "255.255.255.0" }
export function ipv4(value: string): number {
    if (!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(value)) throw new Error("Invalid IPv4 address")
    const octets = value.split(".").map(Number)
    if (octets.some(n => n > 255)) throw new Error("Invalid IPv4 address")
    return octets.reduce((n, octet) => (n * 256 + octet) >>> 0, 0)
}
export const ip_text = (value: number) => [24, 16, 8, 0].map(shift => (value >>> shift) & 255).join(".")
export function cidr_prefix(mask: string): number {
    const value = ipv4(mask)
    let bits = 0
    for (let shift = 31; shift >= 0; shift--) {
        if ((value >>> shift) & 1) bits++
        else break
    }
    return bits
}
export function mask_from_cidr(prefix: number): string {
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 30) throw new Error("Use a contiguous subnet mask with client addresses")
    return ip_text(prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0)
}
// Only top-level computers hold an address. A child computer reaches the network through its parent, and a real machine is never a client.
export function can_hold_address(compute: { kind: string, real?: boolean, parent?: string }): boolean { return compute.kind !== "filesystem" && !compute.real && !compute.parent }
export const network_address = (ip: string, mask: string) => ip_text((ipv4(ip) & ipv4(mask)) >>> 0)
export const broadcast_address = (ip: string, mask: string) => ip_text(((ipv4(ip) & ipv4(mask)) | ~ipv4(mask)) >>> 0)
export function normalize_hostname(id: string, name?: string): string {
    if (id === "vfs") return "jasouza"
    const normalized = (name || id).toLowerCase().replace(/\s+/g, "").replace(/[^a-z0-9.-]+/g, "-").replace(/^[.-]+|[.-]+$/g, "")
    return normalized || "computer"
}
export function mac_for(id: string): string {
    let hash = 0x811c9dc5
    for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193) >>> 0
    const bytes = [0x02, 0x4a, (hash >>> 24) & 0xff, (hash >>> 16) & 0xff, (hash >>> 8) & 0xff, hash & 0xff]
    return bytes.map(b => b.toString(16).padStart(2, "0")).join(":")
}
export type Route_Resolution =
    | { kind: "loopback", ip: string }
    | { kind: "gateway", ip: string, router: Router }
    | { kind: "local", ip: string, router: Router, target_id: string }
    | { kind: "internet", ip: string, router: Router, via: string }
    | { kind: "unreachable", ip: string, reason: string, via?: string }
export function validate_router(router: Router): void {
    const gateway = ipv4(router.gateway), mask = ipv4(router.mask), inverse = (~mask) >>> 0
    if (!mask || (inverse & (inverse + 1)) !== 0 || inverse < 3) throw new Error("Use a contiguous subnet mask with client addresses")
    if ((gateway & inverse) === 0 || (gateway & inverse) === inverse) throw new Error("Gateway must be a usable host address")
}
export function valid_client(router: Router, ip: string): boolean {
    const address = ipv4(ip), gateway = ipv4(router.gateway), mask = ipv4(router.mask), host = (address & ~mask) >>> 0
    return address !== gateway && (address & mask) === (gateway & mask) && host !== 0 && host !== ((~mask) >>> 0)
}
export class Virtual_Network {
    routers: Router[] = [{ ...default_router }]
    clients: Record<string, Client> = { vfs: { router: "router-1", ip: "192.168.1.2" } }
    connect(id: string, router_id: string, ip?: string): void {
        const router = this.routers.find(r => r.id === router_id)
        if (!router) throw new Error("Choose a router")
        if (!ip) {
            const base = (ipv4(router.gateway) & ipv4(router.mask)) >>> 0
            const hosts = (~ipv4(router.mask)) >>> 0
            for (let n = 1; n < Math.min(hosts, 65536); n++) {
                const candidate = ip_text(base + n)
                if (valid_client(router, candidate) && !Object.entries(this.clients).some(([key, client]) => key !== id && client.router === router_id && client.ip === candidate)) { ip = candidate; break }
            }
        }
        if (!ip || !valid_client(router, ip)) throw new Error("IP must be a usable address in this router's subnet")
        if (Object.entries(this.clients).some(([key, client]) => key !== id && client.router === router_id && client.ip === ip)) throw new Error("IP address is already in use")
        this.clients[id] = { router: router_id, ip }
    }
    disconnect(id: string): void {
        delete this.clients[id]
    }
    add_router(options: Partial<Router> = {}): Router {
        if (this.routers.length >= 64) throw new Error("A network supports up to 64 routers.")
        let n = 1
        while (this.routers.some(r => r.name === `Router ${n}`)) n++
        let oct = n
        while (!options.gateway && this.routers.some(r => r.gateway === `192.168.${oct}.1`)) oct++
        const router: Router = {
            id: options.id || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `router-${Date.now()}-${n}`),
            name: options.name || `Router ${n}`,
            internet: options.internet ?? true,
            gateway: options.gateway || `192.168.${oct}.1`,
            mask: options.mask || "255.255.255.0",
        }
        validate_router(router)
        this.routers.push(router)
        return router
    }
    update_router(id: string, patch: Partial<Router>): Router {
        const router = this.routers.find(r => r.id === id)
        if (!router) throw new Error("Router not found")
        const previous = { ...router }
        const clients = structuredClone(this.clients)
        try {
            Object.assign(router, patch)
            validate_router(router)
            for (const [client_id, client] of Object.entries(clients)) {
                if (client.router === router.id && !valid_client(router, client.ip)) this.connect(client_id, router.id)
            }
            return router
        } catch (error) {
            Object.assign(router, previous)
            this.clients = clients
            throw error
        }
    }
    remove_router(id: string): void {
        const router = this.routers.find(r => r.id === id)
        if (!router) throw new Error("Router not found")
        const fallback = this.routers.find(r => r !== router)
        if (!fallback) throw new Error("Cannot delete the last router")
        for (const [client_id, client] of Object.entries(this.clients)) {
            if (client.router === router.id) this.connect(client_id, fallback.id)
        }
        this.routers = this.routers.filter(r => r !== router)
    }
    resolve_route(from_id: string, target_ip: string): Route_Resolution {
        const address = ipv4(target_ip)
        const client = this.clients[from_id]
        if ((address >>> 24) === 127 || client?.ip === target_ip) return { kind: "loopback", ip: target_ip }
        const router = this.routers.find(r => r.id === client?.router)
        if (!client || !router || !valid_client(router, client.ip)) {
            return { kind: "unreachable", ip: target_ip, reason: "Network is unreachable" }
        }
        if (target_ip === router.gateway) return { kind: "gateway", ip: target_ip, router }
        const mask = ipv4(router.mask), gateway = ipv4(router.gateway)
        if ((address & mask) === (gateway & mask)) {
            const peer = Object.entries(this.clients).find(([id, c]) => id !== from_id && c.router === router.id && c.ip === target_ip)
            if (peer) return { kind: "local", ip: target_ip, router, target_id: peer[0] }
            return { kind: "unreachable", ip: target_ip, reason: "Destination Host Unreachable", via: router.gateway }
        }
        for (const other of this.routers) {
            if (other.id === router.id) continue
            const other_mask = ipv4(other.mask), other_gw = ipv4(other.gateway)
            if ((address & other_mask) === (other_gw & other_mask)) {
                return { kind: "unreachable", ip: target_ip, reason: "Destination Net Unreachable", via: router.gateway }
            }
        }
        if (!router.internet) return { kind: "unreachable", ip: target_ip, reason: "Network is unreachable", via: router.gateway }
        return { kind: "internet", ip: target_ip, router, via: router.gateway }
    }
    reachable(a: string, b: string): boolean {
        const x = this.clients[a], y = this.clients[b], router = this.routers.find(r => r.id === x?.router)
        return !!(x && y && router && x.router === y.router && valid_client(router, x.ip) && valid_client(router, y.ip))
    }
    internet(id: string): boolean {
        const client = this.clients[id], router = this.routers.find(r => r.id === client?.router)
        return !!(router?.internet && client && valid_client(router, client.ip))
    }
}
export const virtual_network = new Virtual_Network()
let loaded = false
export function load_network(force = false): void {
    if (loaded && !force) return
    loaded = true
    try {
        if (typeof localStorage === "undefined") return
        const saved = JSON.parse(localStorage.getItem("jazu:network") || "null")
        if (!saved || !Array.isArray(saved.routers) || saved.routers.length > 64 || !saved.routers.length) return
        for (const router of saved.routers) {
            if (typeof router.id !== "string" || typeof router.name !== "string" || typeof router.internet !== "boolean") return
            validate_router(router)
        }
        if (!saved.clients || typeof saved.clients !== "object") return
        for (const client of Object.values(saved.clients) as Client[]) {
            const router = saved.routers.find((r: Router) => r.id === client.router)
            if (!router || !valid_client(router, client.ip)) return
        }
        virtual_network.routers = saved.routers; virtual_network.clients = saved.clients
    } catch {}
}
export function save_network(): void {
    if (typeof localStorage !== "undefined") {
        localStorage.setItem("jazu:network", JSON.stringify({ routers: virtual_network.routers, clients: virtual_network.clients }))
    }
    if (typeof document !== "undefined") {
        document.dispatchEvent(new CustomEvent("jazu:network-changed"))
    }
}
