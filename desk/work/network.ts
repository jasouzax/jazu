import type { proc_api, program } from "../kernel/types.ts"
import {
    Virtual_Network,
    virtual_network,
    load_network,
    save_network,
    ipv4,
    cidr_prefix,
    mask_from_cidr,
    network_address,
    broadcast_address,
    mac_for,
    type Router,
} from "../menu/computes/network.ts"

export type Compute_Info = { id: string, name: string, kind: string }

export type Network_Deps = {
    network?: Virtual_Network
    load?: (force?: boolean) => void
    save?: () => void
    current_id?: (p: proc_api) => string
    computes?: () => Compute_Info[]
    fetch?: typeof fetch
    now?: () => number
    sleep?: (ms: number, signal: AbortSignal) => Promise<void>
    get_hostname?: (id: string) => string | null
    set_hostname?: (id: string, name: string) => void
}

function default_sleep(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.resolve()
    return new Promise(resolve => {
        const timer = setTimeout(() => { signal.removeEventListener("abort", on_abort); resolve() }, ms)
        const on_abort = () => { clearTimeout(timer); resolve() }
        signal.addEventListener("abort", on_abort, { once: true })
    })
}

function is_ipv4(value: string): boolean {
    try { ipv4(value); return true } catch { return false }
}

function sanitize_hostname(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "computer"
}

function default_current_id(p: proc_api): string {
    if (p.env.JAZU_COMPUTE) return p.env.JAZU_COMPUTE
    if (typeof window !== "undefined") {
        const snap = (window as unknown as { jazu_computes_snapshot?: { selected?: string } }).jazu_computes_snapshot
        if (snap?.selected) return snap.selected
    }
    try {
        if (typeof sessionStorage !== "undefined") return sessionStorage.getItem("jazu:compute") || "vfs"
    } catch {}
    return "vfs"
}

function default_computes(network: Virtual_Network): Compute_Info[] {
    if (typeof window !== "undefined") {
        const snap = (window as unknown as { jazu_computes_snapshot?: { list?: Compute_Info[] } }).jazu_computes_snapshot
        if (snap?.list?.length) return snap.list.filter(c => c.kind !== "filesystem")
    }
    const list: Compute_Info[] = [{ id: "vfs", name: "Computer 1", kind: "wasm" }]
    for (const id of Object.keys(network.clients)) {
        if (id !== "vfs") list.push({ id, name: id, kind: "wasm" })
    }
    return list
}

function default_get_hostname(id: string): string | null {
    try {
        if (typeof localStorage !== "undefined") return localStorage.getItem(`jazu:hostname:${id}`)
    } catch {}
    return null
}

function default_set_hostname(id: string, name: string): void {
    try {
        if (typeof localStorage !== "undefined") localStorage.setItem(`jazu:hostname:${id}`, name)
    } catch {}
}

export function create_network_programs(deps: Network_Deps = {}): Record<string, program> {
    const net = deps.network ?? virtual_network
    const load = deps.load ?? (() => load_network(true))
    const save = deps.save ?? save_network
    const current_id = deps.current_id ?? default_current_id
    const computes = deps.computes ?? (() => default_computes(net))
    const do_fetch = deps.fetch ?? (typeof fetch !== "undefined" ? fetch.bind(globalThis) : undefined)
    const now = deps.now ?? (() => performance.now())
    const sleep = deps.sleep ?? default_sleep
    const get_stored_hostname = deps.get_hostname ?? default_get_hostname
    const set_stored_hostname = deps.set_hostname ?? default_set_hostname
    const last_router = new Map<string, { router: string, ip?: string }>()

    const compute_hostname = (id: string): string => {
        const stored = get_stored_hostname(id)
        if (stored) return stored
        if (id === "vfs") return "jasouza"
        const info = computes().find(c => c.id === id)
        return info ? sanitize_hostname(info.name) : sanitize_hostname(id)
    }

    const find_compute = (query: string): Compute_Info | undefined => {
        const q = query.toLowerCase()
        return computes().find(c => c.id.toLowerCase() === q || c.name.toLowerCase() === q || compute_hostname(c.id).toLowerCase() === q)
    }

    const find_router = (query: string): Router | undefined => {
        const q = query.toLowerCase()
        return net.routers.find(r => r.id.toLowerCase() === q || r.name.toLowerCase() === q || r.gateway === query || sanitize_hostname(r.name) === q)
    }

    const parse_ip_cidr = (value: string): { ip: string, prefix?: number } => {
        const slash = value.indexOf("/")
        if (slash === -1) {
            ipv4(value)
            return { ip: value }
        }
        const ip = value.slice(0, slash)
        const prefix = Number(value.slice(slash + 1))
        ipv4(ip)
        mask_from_cidr(prefix)
        return { ip, prefix }
    }

    const current_context = (p: proc_api) => {
        load()
        const id = current_id(p)
        const client = net.clients[id]
        const router = client ? net.routers.find(r => r.id === client.router) : undefined
        return { id, client, router }
    }

    const hostname: program = async p => {
        load()
        const id = current_id(p)
        const arg = p.argv[1]
        if (arg === "-h" || arg === "--help") {
            p.stdout.write("Usage: hostname [-i|-I] [NAME]\nShow or set the virtual computer's hostname.\n")
            return 0
        }
        if (arg === "-i" || arg === "-I") {
            const client = net.clients[id]
            p.stdout.write(`${client?.ip ?? "127.0.0.1"}\n`)
            return 0
        }
        if (!arg || arg === "-f" || arg === "-s") {
            p.stdout.write(`${compute_hostname(id)}\n`)
            return 0
        }
        if (arg.startsWith("-")) {
            p.stderr.write(`hostname: invalid option -- '${arg}'\n`)
            return 1
        }
        if (!/^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,61}[a-zA-Z0-9])?$/.test(arg)) {
            p.stderr.write(`hostname: invalid hostname '${arg}'\n`)
            return 1
        }
        set_stored_hostname(id, arg)
        return 0
    }

    const print_ip_link = (p: proc_api, id: string, client?: { router: string, ip: string }, dev?: string): number => {
        if (dev && dev !== "lo" && dev !== "eth0") {
            p.stderr.write(`Device "${dev}" does not exist.\n`)
            return 1
        }
        if (!dev || dev === "lo") {
            p.stdout.write("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN mode DEFAULT group default\n")
            p.stdout.write("    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00\n")
        }
        if (!dev || dev === "eth0") {
            const up = !!client
            const flags = up ? "BROADCAST,MULTICAST,UP,LOWER_UP" : "BROADCAST,MULTICAST"
            const state = up ? "UP" : "DOWN"
            p.stdout.write(`2: eth0: <${flags}> mtu 1500 qdisc fq_codel state ${state} mode DEFAULT group default\n`)
            p.stdout.write(`    link/ether ${mac_for(id)} brd ff:ff:ff:ff:ff:ff\n`)
        }
        return 0
    }

    const print_ip_addr = (p: proc_api, id: string, client?: { router: string, ip: string }, router?: Router, dev?: string): number => {
        if (dev && dev !== "lo" && dev !== "eth0") {
            p.stderr.write(`Device "${dev}" does not exist.\n`)
            return 1
        }
        if (!dev || dev === "lo") {
            p.stdout.write("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default\n")
            p.stdout.write("    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00\n")
            p.stdout.write("    inet 127.0.0.1/8 scope host lo\n")
            p.stdout.write("       valid_lft forever preferred_lft forever\n")
        }
        if (!dev || dev === "eth0") {
            const up = !!(client && router)
            const flags = up ? "BROADCAST,MULTICAST,UP,LOWER_UP" : "BROADCAST,MULTICAST"
            const state = up ? "UP" : "DOWN"
            p.stdout.write(`2: eth0: <${flags}> mtu 1500 qdisc fq_codel state ${state} group default\n`)
            p.stdout.write(`    link/ether ${mac_for(id)} brd ff:ff:ff:ff:ff:ff\n`)
            if (client && router) {
                const prefix = cidr_prefix(router.mask)
                const brd = broadcast_address(client.ip, router.mask)
                p.stdout.write(`    inet ${client.ip}/${prefix} brd ${brd} scope global eth0\n`)
                p.stdout.write(`       valid_lft forever preferred_lft forever\n`)
            }
        }
        return 0
    }

    const print_ip_route = (p: proc_api, client?: { router: string, ip: string }, router?: Router): void => {
        if (!client || !router) return
        if (router.internet) p.stdout.write(`default via ${router.gateway} dev eth0 proto static\n`)
        const prefix = cidr_prefix(router.mask)
        const net_addr = network_address(client.ip, router.mask)
        p.stdout.write(`${net_addr}/${prefix} dev eth0 proto kernel scope link src ${client.ip}\n`)
    }

    const neighbors_for = (id: string, router?: Router) => {
        if (!router) return []
        const list: { ip: string, mac: string, label: string }[] = [
            { ip: router.gateway, mac: mac_for(`router:${router.id}`), label: router.name },
        ]
        for (const [peer_id, peer] of Object.entries(net.clients)) {
            if (peer_id !== id && peer.router === router.id) {
                list.push({ ip: peer.ip, mac: mac_for(peer_id), label: compute_hostname(peer_id) })
            }
        }
        return list
    }

    const ip_cmd: program = async p => {
        const { id, client, router } = current_context(p)
        const args = p.argv.slice(1)
        if (!args.length || args[0] === "-h" || args[0] === "--help" || args[0] === "help") {
            p.stdout.write(
                "Usage: ip [ OBJECT { COMMAND | help } ]\n" +
                "OBJECT := { addr | link | route | neigh | router }\n" +
                "  ip addr [show | add IP[/CIDR] dev eth0 | del IP[/CIDR] dev eth0]\n" +
                "  ip link [show | set eth0 up|down]\n" +
                "  ip route [show | add default via GW | del default]\n" +
                "  ip neigh [show]\n" +
                "  ip router [list | add [NAME] | set ROUTER ... | connect ROUTER | del ROUTER]\n",
            )
            return 0
        }

        const obj = args[0]
        const sub = args[1] || "show"

        if (obj === "a" || obj === "addr" || obj === "address") {
            if (sub === "show" || sub === "list" || sub === "dev") {
                const dev = sub === "dev" ? args[2] : (args[2] === "dev" ? args[3] : args[2])
                return print_ip_addr(p, id, client, router, dev)
            }
            if (sub === "add" || sub === "set" || sub === "change") {
                const addr_arg = args[2]
                if (!addr_arg) { p.stderr.write("ip addr: missing address\n"); return 1 }
                try {
                    const parsed = parse_ip_cidr(addr_arg)
                    const target_router = router ?? net.routers[0]
                    if (parsed.prefix !== undefined) {
                        const mask = mask_from_cidr(parsed.prefix)
                        if (mask !== target_router.mask) net.update_router(target_router.id, { mask })
                    }
                    net.connect(id, target_router.id, parsed.ip)
                    last_router.set(id, { router: target_router.id, ip: parsed.ip })
                    save()
                    return 0
                } catch (error) {
                    p.stderr.write(`ip addr: ${error instanceof Error ? error.message : String(error)}\n`)
                    return 1
                }
            }
            if (sub === "del" || sub === "delete" || sub === "flush") {
                if (client) last_router.set(id, { router: client.router, ip: client.ip })
                net.disconnect(id)
                save()
                return 0
            }
            p.stderr.write(`ip addr: unknown command '${sub}'\n`)
            return 1
        }

        if (obj === "l" || obj === "link") {
            if (sub === "show" || sub === "list") {
                const dev = args[2] === "dev" ? args[3] : args[2]
                return print_ip_link(p, id, client, dev)
            }
            if (sub === "set") {
                const rest = args.slice(2).filter(a => a !== "dev")
                const dev = rest[0] === "up" || rest[0] === "down" ? "eth0" : rest[0]
                const state = rest[0] === "up" || rest[0] === "down" ? rest[0] : rest[1]
                if (dev !== "eth0") { p.stderr.write(`ip link: cannot modify device '${dev}'\n`); return 1 }
                if (state === "down") {
                    if (client) last_router.set(id, { router: client.router, ip: client.ip })
                    net.disconnect(id)
                    save()
                    return 0
                }
                if (state === "up") {
                    if (!client) {
                        const prev = last_router.get(id)
                        const target_router = (prev && net.routers.find(r => r.id === prev.router)) || net.routers[0]
                        try {
                            net.connect(id, target_router.id, prev?.ip)
                        } catch {
                            net.connect(id, target_router.id)
                        }
                        save()
                    }
                    return 0
                }
                p.stderr.write("Usage: ip link set eth0 up|down\n")
                return 1
            }
            p.stderr.write(`ip link: unknown command '${sub}'\n`)
            return 1
        }

        if (obj === "r" || obj === "route") {
            if (sub === "show" || sub === "list") {
                print_ip_route(p, client, router)
                return 0
            }
            if (sub === "add" || sub === "replace") {
                const via_idx = args.indexOf("via")
                const gw = via_idx !== -1 ? args[via_idx + 1] : undefined
                if (args[2] !== "default" || !gw) {
                    p.stderr.write("Usage: ip route add default via <gateway>\n")
                    return 1
                }
                const target_router = net.routers.find(r => r.gateway === gw)
                if (!target_router) {
                    p.stderr.write(`ip route: Nexthop has invalid gateway (${gw})\n`)
                    return 2
                }
                try {
                    net.connect(id, target_router.id)
                    target_router.internet = true
                    save()
                    return 0
                } catch (error) {
                    p.stderr.write(`ip route: ${error instanceof Error ? error.message : String(error)}\n`)
                    return 1
                }
            }
            if (sub === "del" || sub === "delete") {
                if (args[2] !== "default") {
                    p.stderr.write("Usage: ip route del default\n")
                    return 1
                }
                if (!router) { p.stderr.write("RTNETLINK answers: No such process\n"); return 2 }
                router.internet = false
                save()
                return 0
            }
            p.stderr.write(`ip route: unknown command '${sub}'\n`)
            return 1
        }

        if (obj === "n" || obj === "neigh" || obj === "neighbor") {
            for (const entry of neighbors_for(id, router)) {
                p.stdout.write(`${entry.ip} dev eth0 lladdr ${entry.mac} REACHABLE\n`)
            }
            return 0
        }

        if (obj === "router") {
            if (sub === "list" || sub === "show") {
                for (const r of net.routers) {
                    const mark = router?.id === r.id ? "*" : " "
                    const count = Object.values(net.clients).filter(c => c.router === r.id).length
                    p.stdout.write(`${mark} ${r.name} (${r.id})  ${r.gateway}/${cidr_prefix(r.mask)}  internet:${r.internet ? "on" : "off"}  clients:${count}\n`)
                }
                return 0
            }
            if (sub === "add") {
                const opts: Partial<Router> = {}
                for (let i = 2; i < args.length; i++) {
                    const flag = args[i]
                    if (flag === "--gateway" && args[i + 1]) opts.gateway = args[++i]
                    else if (flag === "--mask" && args[i + 1]) opts.mask = args[++i]
                    else if (flag === "--internet" && args[i + 1]) opts.internet = ["on", "true", "1", "yes"].includes(args[++i].toLowerCase())
                    else if (!flag.startsWith("-") && !opts.name) opts.name = flag
                }
                try {
                    const created = net.add_router(opts)
                    save()
                    p.stdout.write(`Added ${created.name} (${created.gateway}/${cidr_prefix(created.mask)})\n`)
                    return 0
                } catch (error) {
                    p.stderr.write(`ip router add: ${error instanceof Error ? error.message : String(error)}\n`)
                    return 1
                }
            }
            if (sub === "set") {
                const target = args[2] ? find_router(args[2]) : undefined
                if (!target) { p.stderr.write("ip router set: router not found\n"); return 1 }
                const patch: Partial<Router> = {}
                for (let i = 3; i < args.length; i++) {
                    const flag = args[i]
                    if (flag === "--name" && args[i + 1]) patch.name = args[++i]
                    else if (flag === "--gateway" && args[i + 1]) patch.gateway = args[++i]
                    else if (flag === "--mask" && args[i + 1]) patch.mask = args[++i]
                    else if (flag === "--internet" && args[i + 1]) patch.internet = ["on", "true", "1", "yes"].includes(args[++i].toLowerCase())
                }
                try {
                    net.update_router(target.id, patch)
                    save()
                    return 0
                } catch (error) {
                    p.stderr.write(`ip router set: ${error instanceof Error ? error.message : String(error)}\n`)
                    return 1
                }
            }
            if (sub === "connect") {
                const target = args[2] ? find_router(args[2]) : undefined
                if (!target) { p.stderr.write("ip router connect: router not found\n"); return 1 }
                try {
                    net.connect(id, target.id, args[3])
                    save()
                    p.stdout.write(`Connected to ${target.name} (${net.clients[id].ip})\n`)
                    return 0
                } catch (error) {
                    p.stderr.write(`ip router connect: ${error instanceof Error ? error.message : String(error)}\n`)
                    return 1
                }
            }
            if (sub === "del" || sub === "delete") {
                const target = args[2] ? find_router(args[2]) : undefined
                if (!target) { p.stderr.write("ip router del: router not found\n"); return 1 }
                try {
                    net.remove_router(target.id)
                    save()
                    return 0
                } catch (error) {
                    p.stderr.write(`ip router del: ${error instanceof Error ? error.message : String(error)}\n`)
                    return 1
                }
            }
            p.stderr.write(`ip router: unknown command '${sub}'\n`)
            return 1
        }

        p.stderr.write(`Object "${obj}" is unknown, try "ip help".\n`)
        return 1
    }

    const ifconfig: program = async p => {
        const { id, client, router } = current_context(p)
        const args = p.argv.slice(1)
        if (args[0] === "-h" || args[0] === "--help") {
            p.stdout.write("Usage: ifconfig [-a] [INTERFACE [ADDRESS] [netmask MASK] [up|down]]\n")
            return 0
        }
        const show_all = args.includes("-a")
        const clean = args.filter(a => a !== "-a")
        if (clean.length <= 1) {
            const dev = clean[0]
            if (dev && dev !== "eth0" && dev !== "lo") {
                p.stderr.write(`${dev}: error fetching interface information: Device not found\n`)
                return 1
            }
            if (!dev || dev === "eth0") {
                const up = !!(client && router)
                if (up || show_all || dev === "eth0") {
                    const flags = up ? "UP,BROADCAST,RUNNING,MULTICAST" : "BROADCAST,MULTICAST"
                    p.stdout.write(`eth0: flags=${up ? 4163 : 4098}<${flags}>  mtu 1500\n`)
                    if (client && router) {
                        p.stdout.write(`        inet ${client.ip}  netmask ${router.mask}  broadcast ${broadcast_address(client.ip, router.mask)}\n`)
                    }
                    p.stdout.write(`        ether ${mac_for(id)}  txqueuelen 1000  (Ethernet)\n`)
                    p.stdout.write(`        RX packets 0  bytes 0 (0.0 B)  TX packets 0  bytes 0 (0.0 B)\n\n`)
                }
            }
            if (!dev || dev === "lo") {
                p.stdout.write("lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n")
                p.stdout.write("        inet 127.0.0.1  netmask 255.0.0.0\n")
                p.stdout.write("        loop  txqueuelen 1000  (Local Loopback)\n")
                p.stdout.write("        RX packets 0  bytes 0 (0.0 B)  TX packets 0  bytes 0 (0.0 B)\n")
            }
            return 0
        }

        const dev = clean[0]
        if (dev !== "eth0") {
            p.stderr.write(`ifconfig: cannot configure '${dev}'\n`)
            return 1
        }
        let ip_arg: string | undefined
        let mask_arg: string | undefined
        let action: "up" | "down" | undefined
        for (let i = 1; i < clean.length; i++) {
            const token = clean[i]
            if (token === "up" || token === "down") action = token
            else if (token === "netmask" && clean[i + 1]) mask_arg = clean[++i]
            else if (!ip_arg) ip_arg = token
        }
        try {
            if (action === "down") {
                if (client) last_router.set(id, { router: client.router, ip: client.ip })
                net.disconnect(id)
                save()
                return 0
            }
            const target_router = router ?? net.routers[0]
            if (mask_arg) net.update_router(target_router.id, { mask: mask_arg })
            if (ip_arg) {
                const parsed = parse_ip_cidr(ip_arg)
                if (parsed.prefix !== undefined) net.update_router(target_router.id, { mask: mask_from_cidr(parsed.prefix) })
                net.connect(id, target_router.id, parsed.ip)
                last_router.set(id, { router: target_router.id, ip: parsed.ip })
            } else if (action === "up" && !client) {
                const prev = last_router.get(id)
                net.connect(id, prev?.router || target_router.id, prev?.ip)
            }
            save()
            return 0
        } catch (error) {
            p.stderr.write(`ifconfig: ${error instanceof Error ? error.message : String(error)}\n`)
            return 1
        }
    }

    const route_cmd: program = async p => {
        const { id, client, router } = current_context(p)
        const args = p.argv.slice(1)
        if (args[0] === "-h" || args[0] === "--help") {
            p.stdout.write("Usage: route [-n] | route add default gw GATEWAY | route del default\n")
            return 0
        }
        if (args[0] === "add" && args[1] === "default" && args[2] === "gw" && args[3]) {
            const target_router = net.routers.find(r => r.gateway === args[3])
            if (!target_router) { p.stderr.write(`route: gateway ${args[3]} not found\n`); return 1 }
            try {
                net.connect(id, target_router.id)
                target_router.internet = true
                save()
                return 0
            } catch (error) {
                p.stderr.write(`route: ${error instanceof Error ? error.message : String(error)}\n`)
                return 1
            }
        }
        if (args[0] === "del" && args[1] === "default") {
            if (!router) { p.stderr.write("SIOCDELRT: No such process\n"); return 1 }
            router.internet = false
            save()
            return 0
        }
        p.stdout.write("Kernel IP routing table\n")
        p.stdout.write("Destination     Gateway         Genmask         Flags Metric Ref    Use Iface\n")
        if (client && router) {
            const net_addr = network_address(client.ip, router.mask)
            if (router.internet) {
                p.stdout.write(`${"0.0.0.0".padEnd(16)}${router.gateway.padEnd(16)}${"0.0.0.0".padEnd(16)}UG    0      0        0 eth0\n`)
            }
            p.stdout.write(`${net_addr.padEnd(16)}${"0.0.0.0".padEnd(16)}${router.mask.padEnd(16)}U     0      0        0 eth0\n`)
        }
        return 0
    }

    const arp_cmd: program = async p => {
        const { id, router } = current_context(p)
        const args = p.argv.slice(1)
        if (args[0] === "-h" || args[0] === "--help") {
            p.stdout.write("Usage: arp [-a|-n]\nDisplay the virtual LAN ARP cache.\n")
            return 0
        }
        const numeric = args.includes("-n")
        const bsd = args.includes("-a")
        const entries = neighbors_for(id, router)
        if (bsd) {
            for (const entry of entries) {
                const name = numeric ? "?" : entry.label
                p.stdout.write(`${name} (${entry.ip}) at ${entry.mac} [ether] on eth0\n`)
            }
            return 0
        }
        p.stdout.write("Address                  HWtype  HWaddress           Flags Mask            Iface\n")
        for (const entry of entries) {
            const host = numeric ? entry.ip : entry.label
            p.stdout.write(`${host.padEnd(25)}ether   ${entry.mac.padEnd(20)}C                     eth0\n`)
        }
        return 0
    }

    const resolve_doh = async (domain: string, signal: AbortSignal): Promise<string | null> => {
        if (!do_fetch) return null
        const endpoints = [
            `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=A`,
            `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A`,
        ]
        for (const url of endpoints) {
            try {
                const res = await do_fetch(url, { headers: { Accept: "application/dns-json" }, signal })
                if (!res.ok) continue
                const data = await res.json() as { Status?: number, Answer?: { type?: number, data?: string }[] }
                if (data.Status === 3) return null
                const record = data.Answer?.find(a => a.type === 1 && a.data && is_ipv4(a.data))
                if (record?.data) return record.data
            } catch (error) {
                if (signal.aborted) throw error
            }
        }
        return null
    }

    const ping: program = async p => {
        const { id } = current_context(p)
        let count = 4
        let interval_ms = 250
        let timeout_ms = 3000
        let quiet = false
        let target: string | undefined

        for (let i = 1; i < p.argv.length; i++) {
            const arg = p.argv[i]
            if (arg === "-h" || arg === "--help") {
                p.stdout.write("Usage: ping [-c count] [-i interval] [-W timeout] [-q] destination\n")
                return 0
            }
            if (arg === "-c" && p.argv[i + 1]) { count = Math.max(1, Number(p.argv[++i]) || 4); continue }
            if (arg === "-i" && p.argv[i + 1]) { interval_ms = Math.max(50, Math.round((Number(p.argv[++i]) || 0.25) * 1000)); continue }
            if (arg === "-W" && p.argv[i + 1]) { timeout_ms = Math.max(100, Math.round((Number(p.argv[++i]) || 3) * 1000)); continue }
            if (arg === "-q") { quiet = true; continue }
            if (arg === "-4" || arg === "-n") continue
            if (arg.startsWith("-")) { p.stderr.write(`ping: invalid option -- '${arg}'\n`); return 2 }
            target = arg
        }
        if (!target) { p.stderr.write("ping: usage error: Destination address required\n"); return 2 }

        const ac = new AbortController()
        const on_abort = () => ac.abort()
        p.signal.addEventListener("abort", on_abort, { once: true })
        p.on_interrupt(() => ac.abort())

        try {
            let resolved_ip: string | undefined
            let label = target
            let is_domain = false

            if (target.toLowerCase() === "localhost") {
                resolved_ip = "127.0.0.1"
            } else if (target.toLowerCase() === "gateway") {
                const gw = net.routers.find(r => r.id === net.clients[id]?.router)?.gateway
                if (!gw) { p.stderr.write("ping: gateway: Network is unreachable\n"); return 2 }
                resolved_ip = gw
            } else if (is_ipv4(target)) {
                resolved_ip = target
            } else {
                const peer = find_compute(target)
                if (peer) {
                    const peer_ip = net.clients[peer.id]?.ip
                    if (!peer_ip) { p.stderr.write(`ping: ${target}: No route to host (computer is disconnected)\n`); return 2 }
                    resolved_ip = peer_ip
                    label = `${peer.name}`
                } else {
                    const target_router = find_router(target)
                    if (target_router) {
                        resolved_ip = target_router.gateway
                        label = target_router.name
                    } else {
                        is_domain = true
                    }
                }
            }

            if (is_domain) {
                const client = net.clients[id]
                const router = client ? net.routers.find(r => r.id === client.router) : undefined
                if (!client || !router || !router.internet) {
                    p.stderr.write(`ping: ${target}: Temporary failure in name resolution (internet disabled or disconnected)\n`)
                    return 2
                }
                const dns_ip = await resolve_doh(target, ac.signal)
                if (ac.signal.aborted) return 130
                if (!dns_ip) {
                    p.stderr.write(`ping: ${target}: Name or service not known\n`)
                    return 2
                }
                resolved_ip = dns_ip
            }

            const route = net.resolve_route(id, resolved_ip!)
            if (route.kind === "unreachable" && !route.via) {
                p.stderr.write(`ping: connect: ${route.reason}\n`)
                return 2
            }

            p.stdout.write(`PING ${label} (${resolved_ip}) 56(84) bytes of data.\n`)

            let transmitted = 0
            let received = 0
            const rtts: number[] = []
            const t_start = now()

            for (let seq = 1; seq <= count; seq++) {
                if (ac.signal.aborted) break
                transmitted++
                if (route.kind === "unreachable") {
                    if (!quiet) p.stdout.write(`From ${route.via} icmp_seq=${seq} ${route.reason}\n`)
                } else if (route.kind === "loopback") {
                    const rtt = 0.04
                    received++; rtts.push(rtt)
                    if (!quiet) p.stdout.write(`64 bytes from ${resolved_ip}: icmp_seq=${seq} ttl=64 time=${rtt.toFixed(2)} ms\n`)
                } else if (route.kind === "gateway" || route.kind === "local") {
                    const rtt = 0.35 + (seq % 3) * 0.12
                    received++; rtts.push(rtt)
                    if (!quiet) p.stdout.write(`64 bytes from ${resolved_ip}: icmp_seq=${seq} ttl=64 time=${rtt.toFixed(2)} ms\n`)
                } else if (route.kind === "internet") {
                    if (!do_fetch) {
                        if (!quiet) p.stdout.write(`From ${route.via} icmp_seq=${seq} Network is unreachable\n`)
                    } else {
                        const probe_signal = AbortSignal.any([ac.signal, AbortSignal.timeout(timeout_ms)])
                        const t0 = now()
                        try {
                            await do_fetch(`https://${is_domain ? target : resolved_ip}`, { mode: "no-cors", cache: "no-store", signal: probe_signal })
                            const rtt = Math.max(0.1, now() - t0)
                            received++; rtts.push(rtt)
                            if (!quiet) p.stdout.write(`64 bytes from ${resolved_ip}: icmp_seq=${seq} ttl=57 time=${rtt.toFixed(1)} ms\n`)
                        } catch {
                            if (ac.signal.aborted) break
                            if (!quiet) p.stdout.write(`Request timeout for icmp_seq ${seq}\n`)
                        }
                    }
                }
                if (seq < count && !ac.signal.aborted) await sleep(interval_ms, ac.signal)
            }

            const total_ms = Math.round(now() - t_start)
            const loss = transmitted ? Math.round(((transmitted - received) / transmitted) * 100) : 100
            p.stdout.write(`\n--- ${label} ping statistics ---\n`)
            p.stdout.write(`${transmitted} packets transmitted, ${received} received, ${loss}% packet loss, time ${total_ms}ms\n`)
            if (rtts.length > 0) {
                const min = Math.min(...rtts), max = Math.max(...rtts), avg = rtts.reduce((a, b) => a + b, 0) / rtts.length
                p.stdout.write(`rtt min/avg/max = ${min.toFixed(3)}/${avg.toFixed(3)}/${max.toFixed(3)} ms\n`)
            }
            if (ac.signal.aborted) return 130
            return received > 0 ? 0 : 1
        } finally {
            p.signal.removeEventListener("abort", on_abort)
        }
    }

    return { ping, ip: ip_cmd, ifconfig, route: route_cmd, arp: arp_cmd, hostname }
}

export const network_programs: Record<string, program> = create_network_programs()
