import { test } from "node:test"
import assert from "node:assert/strict"
import { resource_fixture } from "../../helpers/resources.ts"
import { accounts_route } from "../../../cloud/api/auth/accounts.ts"
import { auth_route, auth_hash, read_session } from "../../../cloud/api/auth.ts"
import { compute_actor } from "../../../cloud/api/node_access.ts"

test("concurrent password checks are bounded per isolate and release capacity",async()=>{
    const f=await resource_fixture();try{
        const responses=await Promise.all(Array.from({length:3},async(_,i)=>accounts_route(await f.request("/api/_/auth/accounts/login","john",{address:`unknown${i}@example.com`,password:"an incorrect but valid length password"}),f.env)))
        assert.deepEqual(responses.map(response=>response.status).sort(),[401,401,429])
        assert.equal((await accounts_route(await f.request("/api/_/auth/accounts/login","john",{address:"unknown0@example.com",password:"another incorrect password"}),f.env)).status,401)
    }finally{f.db.close()}
})
test("a resource owner invites a JAZU account; enrollment is one-use and login has no Google or site-owner authority", async () => {
    const f = await resource_fixture()
    try {
        const invite = await accounts_route(
                await f.request("/api/_/auth/accounts/invite", "eva", { address: "new@ppl.example.com" }),
                f.env
            ),
            value = (await invite.json()) as any
        assert.equal(invite.status, 201)
        assert(value.subject.startsWith("jazu:"))
        assert.equal(
            JSON.stringify(f.db.prepare("SELECT * FROM auth_account_invites").all()).includes(
                value.enrollment_url.split("=")[1]
            ),
            false
        )
        const token = new URL(value.enrollment_url).hash.split("=")[1],
            password = "a private password chosen by recipient"
        const post = (path: string, body: unknown) =>
            new Request(`https://example.com/api/_/auth/accounts/${path}`, {
                method: "POST",
                headers: { origin: "https://example.com", "x-jazu-work": "1", "content-type": "application/json" },
                body: JSON.stringify(body)
            })
        const enrolled = await accounts_route(post("enroll", { token, password }), f.env)
        assert.equal(enrolled.status, 200)
        assert.equal(
            (await accounts_route(post("enroll", { token, password: "a different password to overwrite" }), f.env))
                .status,
            400
        )
        const cookie = enrolled.headers
            .getSetCookie()
            .find((value) => value.startsWith("__Host-jazu_session="))!
            .split(";")[0]
        const session = await read_session(new Request("https://example.com", { headers: { cookie } }), f.env)
        assert.equal(session!.role, "client")
        assert.equal(session!.account, true)
        assert.equal(session!.email, "new@ppl.example.com")
        assert.equal(compute_actor(session, f.env)!.account, "new@ppl.example.com")
        assert.equal(
            (await accounts_route(post("login", { address: "new@ppl.example.com", password: "incorrect" }), f.env))
                .status,
            401
        )
        assert.equal(
            (await accounts_route(post("login", { address: "NEW@PPL.EXAMPLE.COM", password }), f.env)).status,
            200
        )
        const stored = f.db.prepare("SELECT password_hash FROM auth_accounts WHERE subject = ?").get(value.subject)!
            .password_hash as string
        assert(stored.startsWith("scrypt$16384$8$5$"))
        assert(!stored.includes(password))
    } finally {
        f.db.close()
    }
})
test("account creation cannot reassign existing names, impersonate excluded resource owners, or use unrelated domains", async () => {
    const f = await resource_fixture()
    try {
        assert.equal(
            (
                await accounts_route(
                    await f.request("/api/_/auth/accounts/invite", "eva", { address: "eva@example.com" }),
                    f.env
                )
            ).status,
            409
        )
        assert.equal(
            (
                await accounts_route(
                    await f.request("/api/_/auth/accounts/invite", "eva", { address: "a@external.example" }),
                    f.env
                )
            ).status,
            400
        )
        assert.equal(
            (
                await accounts_route(
                    await f.request("/api/_/auth/accounts/invite", "john", { address: "new@example.com" }),
                    f.env
                )
            ).status,
            403
        )
        const config = JSON.parse(f.env.NODE_ACCESS!)
        config.pc.owners = ["unclaimed@example.com"]
        f.env.NODE_ACCESS = JSON.stringify(config)
        assert.equal(
            (
                await accounts_route(
                    await f.request("/api/_/auth/accounts/invite", "owner", { address: "unclaimed@example.com" }),
                    f.env
                )
            ).status,
            403
        )
    } finally {
        f.db.close()
    }
})
test("password changes revoke every old session and deletion reserves the address permanently", async () => {
    const f = await resource_fixture()
    try {
        const { account_password } = await import("../../../cloud/api/auth/accounts.ts")
        const old = "previous password that was private",
            password = "replacement password that stays private"
        f.db
            .prepare("UPDATE auth_accounts SET password_hash = ? WHERE subject = 'jazu:eva'")
            .run(await account_password(old))
        const changed = await accounts_route(
            await f.request("/api/_/auth/accounts/password", "eva", { previous: old, password }),
            f.env
        )
        assert.equal(changed.status, 200)
        assert.equal(await read_session(await f.request("/api/_/session"), f.env), null)
        const cookie = changed.headers
                .getSetCookie()
                .find((value) => value.startsWith("__Host-jazu_session="))!
                .split(";")[0],
            refresh = cookie.split("=")[1],
            csrf = await auth_hash(`csrf\n${refresh}`)
        const deleted = await auth_route(
            new Request("https://example.com/api/_/auth/account/delete", {
                method: "POST",
                headers: {
                    cookie,
                    origin: "https://example.com",
                    "x-jazu-work": "1",
                    "x-jazu-csrf": csrf,
                    "x-jazu-confirm-delete": "account"
                }
            }),
            f.env
        )
        assert.equal(deleted.status, 200)
        assert.equal(
            f.db.prepare("SELECT disabled FROM auth_accounts WHERE address = 'eva@example.com'").get()!.disabled,
            1
        )
        assert.equal(
            await read_session(new Request("https://example.com/api/_/session", { headers: { cookie } }), f.env),
            null
        )
    } finally {
        f.db.close()
    }
})
test("login is same-origin, bounded and rate limited, including unknown account addresses", async () => {
    const f = await resource_fixture()
    try {
        const path = "/api/_/auth/accounts/login",
            cross = await f.request(path, "john", { address: "missing@example.com", password: "incorrect" })
        cross.headers.set("origin", "https://evil.example")
        assert.equal((await accounts_route(cross, f.env)).status, 403)
        const huge = await f.request(path, "john", { password: "x".repeat(17000) })
        assert.equal((await accounts_route(huge, f.env)).status, 400)
        for (let i = 0; i < 10; i++)
            assert.equal(
                (
                    await accounts_route(
                        await f.request(path, "john", { address: "missing@example.com", password: "incorrect" }),
                        f.env
                    )
                ).status,
                401
            )
        assert.equal(
            (
                await accounts_route(
                    await f.request(path, "john", { address: "missing@example.com", password: "incorrect" }),
                    f.env
                )
            ).status,
            429
        )
    } finally {
        f.db.close()
    }
})
