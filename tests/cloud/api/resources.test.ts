import { test } from "node:test"
import assert from "node:assert/strict"
import { resource_fixture } from "../../helpers/resources.ts"
import { resources_route } from "../../../cloud/api/resources.ts"
import { resource_catalog } from "../../../cloud/api/resource_policy.ts"
import { request_actor, permitted_node } from "../../../cloud/api/node_access.ts"
import { editor_route } from "../../../cloud/api/editor.ts"
import { resource_git } from "../../../cloud/repo/resource.ts"
import { verify_origin } from "../../../shared/sign.ts"

test("JAZU research reads forward verified provider proof for node authorization",async()=>{
    const f=await resource_fixture();try{
        const config=JSON.parse(f.env.NODE_ACCESS!);delete config.pc.projects;f.env.NODE_ACCESS=JSON.stringify(config)
        let called=false
        const response=await editor_route(await f.request("/api/_/editor?node=pc","john",{action:"read",target:"research",project:"calc",path:"/",lang:"en",viewer:{email:"forged@gmail.com",account:false}}),f.env as any,async request=>{
            called=true
            const body=await (request as Request).json() as any
            assert.deepEqual(body.viewer,{email:"john@ppl.example.com",account:true})
            assert.equal(body.actor,"john@ppl.example.com")
            return Response.json({data:{editable:true}})
        })
        assert.equal(response.status,200);assert.equal(called,true)
    }finally{f.db.close()}
})

test("project token issuance has an atomic quota and prunes expired grants",async()=>{
    const f=await resource_fixture();try{
        const path="/api/_/resources/projects/pc/calc/token"
        for(let i=0;i<20;i++)assert.equal((await resources_route(await f.request(path,"john",{}),f.env)).status,200)
        assert.equal((await resources_route(await f.request(path,"john",{}),f.env)).status,429)
        f.db.prepare("UPDATE resource_tokens SET expires_at = 1").run()
        assert.equal((await resources_route(await f.request(path,"john",{}),f.env)).status,200)
        assert.equal(f.db.prepare("SELECT count(*) AS n FROM resource_tokens").get()!.n,1)
    }finally{f.db.close()}
})

test("website membership changes cannot create partial node access without an operator-selected directory", async () => {
    const f = await resource_fixture()
    try {
        const config = JSON.parse(f.env.NODE_ACCESS!)
        config.pc.members = {}
        delete config.pc.member_root
        f.env.NODE_ACCESS = JSON.stringify(config)
        const resource = (await resource_catalog(f.env)).resources.find((resource) => resource.key === "node:pc")!
        const response = await resources_route(
            await f.request(
                "/api/_/resources/nodes/pc/access",
                "eva",
                {
                    policy: { owners: ["eva@example.com"], members: { "john@ppl.example.com": "r" } },
                    revision: 0,
                    base_revision: resource.base_revision
                },
                "PUT"
            ),
            f.env
        )
        assert.equal(response.status, 400)
        assert.match(await response.text(), /member_root/)
        assert.equal(f.db.prepare("SELECT count(*) AS n FROM resource_access").get()!.n, 0)
    } finally {
        f.db.close()
    }
})
test("project-only membership never grants node access; excluded site owners cannot read or manage", async () => {
    const f = await resource_fixture()
    try {
        const config = JSON.parse(f.env.NODE_ACCESS!)
        config.pc.members = {}
        f.env.NODE_ACCESS = JSON.stringify(config)
        const response = await resources_route(await f.request("/api/_/resources", "john"), f.env),
            data = (await response.json()) as any
        assert.deepEqual(
            data.resources.map((item: any) => item.key),
            ["project:pc:calc"]
        )
        assert.equal(
            permitted_node(f.env, "pc", await request_actor(await f.request("/api/_/resources", "john"), f.env)),
            null
        )
        assert.equal(JSON.stringify(data).includes("/shared"), false)
        assert.equal(JSON.stringify(data).includes("eva@example.com"), false)
        const owner = await resources_route(await f.request("/api/_/resources", "owner"), f.env)
        assert.deepEqual(((await owner.json()) as any).resources, [])
        const forbidden = await resources_route(
            await f.request("/api/_/resources/projects/pc/calc/fs", "owner", { op: "read", path: "/secret" }),
            f.env
        )
        assert.equal(forbidden.status, 404)
    } finally {
        f.db.close()
    }
})
test("membership edits check resource ownership, optimistic revisions, current authority and local recovery epochs", async () => {
    const f = await resource_fixture()
    try {
        const resource = (await resource_catalog(f.env)).resources.find((item) => item.key === "node:pc")!
        const body = {
            policy: { owners: ["john@ppl.example.com"], members: { "eva@example.com": "r" } },
            revision: resource.revision,
            base_revision: resource.base_revision
        }
        const path = "/api/_/resources/nodes/pc/access"
        assert.equal((await resources_route(await f.request(path, "owner", body, "PUT"), f.env)).status, 404)
        assert.equal((await resources_route(await f.request(path, "john", body, "PUT"), f.env)).status, 403)
        assert.equal((await resources_route(await f.request(path, "eva", body, "PUT"), f.env)).status, 200)
        assert.deepEqual(f.revoked, ["/revoke-computes"])
        assert.equal(
            (await resources_route(await f.request(path, "eva", body, "PUT"), f.env)).status,
            403,
            "former owner loses management"
        )
        assert.equal(
            (await resources_route(await f.request(path, "john", body, "PUT"), f.env)).status,
            409,
            "stale versions cannot overwrite changes"
        )
        const policy = JSON.parse(f.env.NODE_ACCESS!)
        policy.pc.revision = "local-recovery"
        f.env.NODE_ACCESS = JSON.stringify(policy)
        assert.equal((await resource_catalog(f.env)).resources.find((item) => item.key === "node:pc")!.revision, 0)
        assert.equal(
            (
                await resources_route(
                    await f.request(
                        path,
                        "eva",
                        { ...body, base_revision: (await resource_catalog(f.env)).resources[0].base_revision },
                        "PUT"
                    ),
                    f.env
                )
            ).status,
            200
        )
    } finally {
        f.db.close()
    }
})
test("project operations use fixed origin and signed identity-free scoped commands; execute is separate", async () => {
    const f = await resource_fixture()
    try {
        const received: any[] = [],
            upstream: typeof fetch = async (input) => {
                const request = input as Request
                assert.equal(request.url, "https://pc-server.example.com/resource")
                assert(await verify_origin(request, f.env.ORIGIN_HMAC_SECRET!, new Map()))
                received.push(await request.json())
                return Response.json({ result: { op: "write", size: 1 } })
            }
        assert.equal(
            (
                await resources_route(
                    await f.request("/api/_/resources/projects/pc/calc/fs", "john", {
                        op: "write",
                        path: "/a",
                        data: "YQ==",
                        offset: 0
                    }),
                    f.env,
                    upstream
                )
            ).status,
            200
        )
        assert.equal(received[0].rights.execute, false)
        assert.equal(received[0].project, "calc")
        assert.equal(
            (
                await resources_route(
                    await f.request("/api/_/resources/projects/pc/calc/run", "john", { action: "test" }),
                    f.env,
                    upstream
                )
            ).status,
            403
        )
        assert.equal(
            (
                await resources_route(
                    await f.request("/api/_/resources/projects/pc/calc/run", "eva", { action: "unapproved" }),
                    f.env,
                    upstream
                )
            ).status,
            403
        )
        const forged = await f.request("/api/_/resources/projects/pc/calc/fs", "eva", { op: "read", path: "/" })
        forged.headers.set("x-jazu-csrf", "wrong")
        assert.equal((await resources_route(forged, f.env, upstream)).status, 403)
    } finally {
        f.db.close()
    }
})
test("resource Git tokens reflect independent rights, expire on membership changes and cannot be reused on another resource", async () => {
    const f = await resource_fixture()
    try {
        const issued = await resources_route(
                await f.request("/api/_/resources/projects/pc/calc/token", "john", {}),
                f.env
            ),
            value = (await issued.json()) as any
        assert.equal(issued.status, 200)
        const git = new Request("https://repo.example.com/calc/info/refs", {
            headers: { authorization: `Basic ${btoa(value.username + ":" + value.token)}` }
        })
        assert.equal(((await resource_git(git, f.env, "calc", true)) as any).role, "write")
        assert.equal(await resource_git(git, f.env, "other", false), null)
        const resource = (await resource_catalog(f.env)).resources.find((item) => item.project === "calc")!
        await resources_route(
            await f.request(
                "/api/_/resources/projects/pc/calc/access",
                "eva",
                {
                    policy: { owners: ["eva@example.com"], members: { "john@ppl.example.com": "r" } },
                    revision: 0,
                    base_revision: resource.base_revision
                },
                "PUT"
            ),
            f.env
        )
        assert.equal(await resource_git(git, f.env, "calc", false), false)
    } finally {
        f.db.close()
    }
})
test("research editing uses project rights even for the website administrator and strips forged claims", async () => {
    const f = await resource_fixture()
    try {
        const command = {
                action: "edit",
                target: "research",
                project: "calc",
                path: "/",
                lang: "en",
                resource: { read: true, write: true, subject: "forged", project: "calc" }
            },
            forwarded: any[] = [],
            upstream: typeof fetch = async (input) => {
                const request = input as Request
                assert.equal(request.headers.get("x-jazu-client"), "editor-resource")
                forwarded.push(await request.json())
                return Response.json({ data: { unchanged: true } })
            }
        assert.equal(
            (await editor_route(await f.request("/api/_/editor", "owner", command), f.env as any, upstream)).status,
            404
        )
        assert.equal(
            (await editor_route(await f.request("/api/_/editor", "john", command), f.env as any, upstream)).status,
            200
        )
        assert.deepEqual(forwarded[0].resource, { project: "calc", subject: "jazu:john", read: true, write: true })
    } finally {
        f.db.close()
    }
})
