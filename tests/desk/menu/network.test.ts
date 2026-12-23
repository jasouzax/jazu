import { test } from "node:test"
import assert from "node:assert/strict"
import {
    Virtual_Network,
    validate_router,
    ipv4,
    default_router,
    cidr_prefix,
    mask_from_cidr,
    network_address,
    broadcast_address,
    mac_for,
    normalize_hostname,
    can_hold_address,
} from "../../../desk/menu/computes/network.ts"
test("virtual LAN allocates unique usable addresses and isolates routers", () => {
    const network = new Virtual_Network()
    network.connect("second", "router-1")
    assert.equal(network.clients.second.ip, "192.168.1.3")
    assert.equal(network.reachable("vfs", "second"), true)
    assert.throws(() => network.connect("third", "router-1", "192.168.1.3"))
    assert.throws(() => network.connect("third", "router-1", "192.168.1.255"))
    assert.throws(() => network.connect("third", "router-1", "192.168.2.4"))
    network.routers.push({ ...default_router, id: "other", gateway: "10.0.0.1" })
    network.connect("second", "other")
    assert.equal(network.reachable("vfs", "second"), false)
    assert.equal(network.internet("vfs"), true)
    network.routers[0].internet = false
    assert.equal(network.internet("vfs"), false)
    for (const ip of ["256.1.1.1", "1.1.1", "01.1.1.1", "-1.1.1.1"]) assert.throws(() => ipv4(ip))
    assert.throws(() => validate_router({ ...default_router, mask: "255.0.255.0" }))
    assert.throws(() => validate_router({ ...default_router, gateway: "192.168.1.0" }))
})

test("routing, subnet math, and router lifecycle helpers", () => {
    assert.equal(cidr_prefix("255.255.255.0"), 24)
    assert.equal(mask_from_cidr(24), "255.255.255.0")
    assert.equal(network_address("192.168.1.42", "255.255.255.0"), "192.168.1.0")
    assert.equal(broadcast_address("192.168.1.42", "255.255.255.0"), "192.168.1.255")
    assert.match(mac_for("vfs"), /^02:4a:[0-9a-f]{2}:[0-9a-f]{2}:[0-9a-f]{2}:[0-9a-f]{2}$/)
    assert.equal(normalize_hostname("vfs", "Computer 1"), "jasouza")
    assert.equal(normalize_hostname("c2", "Computer 2"), "computer2")
    assert.equal(normalize_hostname("c3", "  My Dev Box! "), "mydevbox")

    const network = new Virtual_Network()
    network.connect("c2", "router-1")
    const r2 = network.add_router({ name: "Lab Router", gateway: "10.0.0.1", mask: "255.255.255.0", internet: false })
    network.connect("c3", r2.id)

    assert.equal(network.resolve_route("vfs", "127.0.0.1").kind, "loopback")
    assert.equal(network.resolve_route("vfs", "192.168.1.1").kind, "gateway")
    assert.equal(network.resolve_route("vfs", "192.168.1.3").kind, "local")
    assert.equal(network.resolve_route("vfs", "192.168.1.99").kind, "unreachable")
    assert.equal(network.resolve_route("vfs", "10.0.0.2").kind, "unreachable")
    assert.equal(network.resolve_route("vfs", "1.1.1.1").kind, "internet")
    assert.equal(network.resolve_route("c3", "1.1.1.1").kind, "unreachable")

    network.disconnect("c2")
    assert.equal(network.resolve_route("c2", "192.168.1.1").kind, "unreachable")
    network.remove_router(r2.id)
    assert.equal(network.clients.c3.router, "router-1")
})

test("only top-level virtual computers hold an address", () => {
    assert.equal(can_hold_address({ kind: "wasm" }), true)
    assert.equal(can_hold_address({ kind: "wasm", parent: "host-computer" }), false)
    assert.equal(can_hold_address({ kind: "wasm", parent: "c1" }), false)
    assert.equal(can_hold_address({ kind: "server", real: true }), false)
    assert.equal(can_hold_address({ kind: "filesystem" }), false)
})
