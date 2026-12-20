import { DatabaseSync } from "node:sqlite"
import { readFileSync, readdirSync } from "node:fs"
import { auth_hash } from "../../cloud/api/auth.ts"
import type { Work_Env, Work_Statement } from "../../cloud/api/work.ts"
export async function resource_fixture() {
    const db = new DatabaseSync(":memory:")
    db.exec("PRAGMA foreign_keys=ON")
    for (const file of readdirSync("cloud/db/migrations")
        .filter((file) => file.endsWith(".sql"))
        .sort())
        db.exec(readFileSync(`cloud/db/migrations/${file}`, "utf8"))
    const revoked: string[] = [],
        env: Work_Env = {
            GOOGLE_ADMIN_SUB: "site-owner",
            NODE_ACCESS: JSON.stringify({
                pc: {
                    owners: ["eva@example.com"],
                    members: { "john@ppl.example.com": "r" },
                    member_root: "/shared/members",
                    passkeys: 0,
                    projects: {
                        calc: {
                            root: "/shared/calc",
                            owners: ["eva@example.com"],
                            members: { "john@ppl.example.com": "rw" },
                            passkeys: 0,
                            actions: { test: { command: "node", args: ["test"] } }
                        }
                    }
                }
            }),
            NODE_ORIGINS: JSON.stringify({ pc: "https://pc-server.example.com" }),
            ORIGIN_HMAC_SECRET: "test-resource-transport-secret-123456789",
            SERVER_HUB: {
                idFromName: () => "main",
                get: () => ({
                    fetch: async (request) => {
                        revoked.push(new URL(request.url).pathname)
                        return Response.json({ revoked: true })
                    }
                })
            },
            DB: {
                prepare(sql) {
                    let values: any[] = []
                    const statement: Work_Statement = {
                        bind(...args) {
                            values = args
                            return statement
                        },
                        async first<T>() {
                            return (db.prepare(sql).get(...values) as T) ?? null
                        },
                        async all<T>() {
                            return { results: db.prepare(sql).all(...values) as T[] }
                        },
                        async run() {
                            return db.prepare(sql).run(...values)
                        }
                    }
                    return statement
                },
                async batch(statements) {
                    db.exec("BEGIN")
                    try {
                        const result = []
                        for (const statement of statements) result.push(await statement.run())
                        db.exec("COMMIT")
                        return result
                    } catch (error) {
                        db.exec("ROLLBACK")
                        throw error
                    }
                }
            }
        }
    async function user(subject: string, address: string, token: string, owner = false) {
        const now = Date.now(),
            hash = await auth_hash(token)
        db.prepare("INSERT INTO auth_users VALUES (?, ?, ?, ?)").run(subject, address, address, now)
        if (subject.startsWith("jazu:"))
            db.prepare(
                "INSERT INTO auth_accounts (subject,address,password_hash,version) VALUES (?, ?, 'unused', 'v1')"
            ).run(subject, address)
        db.prepare(
            "INSERT INTO auth_sessions (token_hash,subject,created_at,last_seen,local_credential) VALUES (?, ?, ?, ?, ?)"
        ).run(hash, subject, now, now, subject.startsWith("jazu:") ? "v1" : null)
        if (owner) {
            for (const id of ["first", "second"])
                db.prepare("INSERT INTO auth_passkeys VALUES (?, ?, 'unused', 0, '[]', 'Test', ?)").run(
                    id,
                    subject,
                    now
                )
            db.prepare("INSERT INTO auth_stepups VALUES (?, ?)").run(hash, now)
        }
    }
    const tokens = { eva: "e".repeat(43), john: "j".repeat(43), owner: "o".repeat(43) }
    await user("jazu:eva", "eva@example.com", tokens.eva)
    await user("jazu:john", "john@ppl.example.com", tokens.john)
    await user("site-owner", "admin@example.com", tokens.owner, true)
    async function request(
        path: string,
        who: keyof typeof tokens = "eva",
        body?: unknown,
        method = body === undefined ? "GET" : "POST"
    ) {
        const token = tokens[who]
        return new Request(`https://example.com${path}`, {
            method,
            headers: {
                cookie: `__Host-jazu_session=${token}`,
                origin: "https://example.com",
                "x-jazu-work": "1",
                "x-jazu-csrf": await auth_hash(`csrf\n${token}`),
                "content-type": "application/json"
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
        })
    }
    return { db, env, request, tokens, revoked, user }
}
