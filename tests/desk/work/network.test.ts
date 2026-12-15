import { test } from "node:test"
import assert from "node:assert/strict"
import { Virtual_Network } from "../../../desk/menu/computes/network.ts"
import { create_network_programs } from "../../../desk/work/network.ts"
import type { proc_api } from "../../../desk/kernel/types.ts"

function make_proc(argv: string[], compute = "vfs"): { proc: proc_api, out: () => string, err: () => string } {
    let stdout = "", stderr = ""
    const ac = new AbortController()
    const stream = (append: (s: string) => void) => ({
        write: append,
        end() {},
        eof() {},
        read: async () => null,
        ended: false,
    })
    const proc: proc_api = {
        uid: 1000,
        gid: 1000,
        pid: 1,
        ppid: 0,
        argv,
        cwd: "/",
        env: { JAZU_COMPUTE: compute },
        stdin: stream(() => {}),
        stdout: stream(s => { stdout += s }),
        stderr: stream(s => { stderr += s }),
        fs: {} as proc_api["fs"],
        interactive: false,
        signal: ac.signal,
        on_interrupt() {},
        spawn: () => ({ pid: 2, done: Promise.resolve(0) }),
        pipe: () => stream(() => {}),
        list_procs: () => [],
        kill: () => false,
        commands: [],
    }
    return { proc, out: () => stdout, err: () => stderr }
}

function setup(fetch_fn?: typeof fetch) {
    const network = new Virtual_Network()
    network.connect("c2", "router-1")
    const r2 = network.add_router({ name: "Router 2", gateway: "10.0.0.1", mask: "255.255.255.0", internet: false })
    network.connect("c3", r2.id)
    const hostnames = new Map<string, string>()
    let saved = 0
    const programs = create_network_programs({
        network,
        load: () => {},
        save: () => { saved++ },
        computes: () => [
            { id: "vfs", name: "Computer 1", kind: "wasm" },
            { id: "c2", name: "Computer 2", kind: "wasm" },
            { id: "c3", name: "Computer 3", kind: "wasm" },
        ],
        sleep: async () => {},
        fetch: fetch_fn,
        get_hostname: id => hostnames.get(id) ?? null,
        set_hostname: (id, name) => { hostnames.set(id, name) },
    })
    return { network, programs, get_saved: () => saved }
}

test("ip, ifconfig, route, arp, and hostname inspect and configure the virtual network", async () => {
    const { network, programs, get_saved } = setup()

    {
        const r = make_proc(["hostname"])
        assert.equal(await programs.hostname(r.proc), 0)
        assert.equal(r.out().trim(), "jasouza")
    }
    {
        const r = make_proc(["hostname"], "c2")
        assert.equal(await programs.hostname(r.proc), 0)
        assert.equal(r.out().trim(), "computer2")
    }
    {
        const r = make_proc(["hostname", "workstation"])
        assert.equal(await programs.hostname(r.proc), 0)
        const r2 = make_proc(["hostname"])
        assert.equal(await programs.hostname(r2.proc), 0)
        assert.equal(r2.out().trim(), "workstation")
    }
    {
        const r = make_proc(["ip", "addr"])
        assert.equal(await programs.ip(r.proc), 0)
        assert.match(r.out(), /inet 192\.168\.1\.2\/24/)
    }
    {
        const r = make_proc(["ip", "addr", "add", "192.168.1.50/24", "dev", "eth0"])
        assert.equal(await programs.ip(r.proc), 0)
        assert.equal(network.clients.vfs.ip, "192.168.1.50")
        assert.ok(get_saved() > 0)
    }
    {
        const r = make_proc(["ifconfig", "eth0"])
        assert.equal(await programs.ifconfig(r.proc), 0)
        assert.match(r.out(), /inet 192\.168\.1\.50\s+netmask 255\.255\.255\.0/)
    }
    {
        const r = make_proc(["route", "-n"])
        assert.equal(await programs.route(r.proc), 0)
        assert.match(r.out(), /0\.0\.0\.0\s+192\.168\.1\.1/)
    }
    {
        const r = make_proc(["arp", "-a"])
        assert.equal(await programs.arp(r.proc), 0)
        assert.match(r.out(), /192\.168\.1\.1/)
        assert.match(r.out(), /192\.168\.1\.3/)
    }
    {
        const down = make_proc(["ip", "link", "set", "eth0", "down"])
        assert.equal(await programs.ip(down.proc), 0)
        assert.equal(Object.hasOwn(network.clients, "vfs"), false)
        const up = make_proc(["ip", "link", "set", "eth0", "up"])
        assert.equal(await programs.ip(up.proc), 0)
        assert.equal(network.clients.vfs?.ip, "192.168.1.50")
    }
})

test("ping handles LAN peers, isolated routers, and internet domains", async () => {
    const fake_fetch = (async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes("dns-query") || url.includes("dns.google")) {
            return new Response(JSON.stringify({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] }), { status: 200 })
        }
        return new Response("", { status: 200 })
    }) as typeof fetch

    const { programs } = setup(fake_fetch)

    {
        const r = make_proc(["ping", "-c", "2", "Computer 2"])
        assert.equal(await programs.ping(r.proc), 0)
        assert.match(r.out(), /64 bytes from 192\.168\.1\.3: icmp_seq=1/)
        assert.match(r.out(), /2 packets transmitted, 2 received, 0% packet loss/)
    }
    {
        const r = make_proc(["ping", "-c", "2", "Computer 3"])
        assert.equal(await programs.ping(r.proc), 1)
        assert.match(r.out(), /Destination Net Unreachable/)
        assert.match(r.out(), /100% packet loss/)
    }
    {
        const r = make_proc(["ping", "-c", "2", "example.com"])
        assert.equal(await programs.ping(r.proc), 0)
        assert.match(r.out(), /PING example\.com \(93\.184\.216\.34\)/)
        assert.match(r.out(), /2 packets transmitted, 2 received, 0% packet loss/)
    }
    {
        const r = make_proc(["ping", "-c", "2", "example.com"], "c3")
        assert.equal(await programs.ping(r.proc), 2)
        assert.match(r.err(), /internet disabled or disconnected/)
    }
})
