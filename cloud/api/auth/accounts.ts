/* Invite-only JAZU accounts. Addresses are stable identifiers, not claims about email ownership. */
import { scrypt, timingSafeEqual, randomBytes } from "node:crypto"
import { auth_hash, read_session, session_token, valid_csrf } from "../auth.ts"
import { cookie, session_cookie, session_lifetime } from "./cookies.ts"
import { access_cookie } from "./jwt.ts"
import { recent_auth } from "./passkey.ts"
import { bounded_json } from "../../../shared/http/json.ts"
import { account_address } from "../../../shared/resource_access.ts"
import { encode_key } from "../../../shared/work/crypto.ts"
import { api_error } from "../../security/headers.ts"
import type { Work_Env } from "../work.ts"
import { resource_catalog, manages_resource } from "../resource_policy.ts"
import { compute_actor } from "../node_access.ts"
import { revoke_server_session } from "../../hub/revoke.ts"
import { realtime_revoke } from "../../room/bus.ts"
const options = { N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 }
class Password_Busy extends Error {}
let password_checks=0
async function derive(password:string,salt:string):Promise<Buffer>{
    if(password_checks>=2)throw new Password_Busy()
    password_checks++
    try{return await new Promise<Buffer>((done,fail)=>scrypt(password,salt,32,options,(error,key)=>error?fail(error):done(key)))}
    finally{password_checks--}
}
const random = () => encode_key(crypto.getRandomValues(new Uint8Array(32)))
const reply = (data: unknown, status = 200) =>
    Response.json(data, {
        status,
        headers: { "cache-control": "no-store", "referrer-policy": "no-referrer", vary: "Cookie" }
    })
const valid_password = (value: unknown): value is string =>
    typeof value === "string" && value.length >= 15 && value.length <= 1024 && !value.includes("\0")
export async function account_password(password: string): Promise<string> {
    if (!valid_password(password)) throw Error("Use a password of 15 to 1024 characters")
    const salt = randomBytes(16).toString("hex"),
        hash = await derive(password, salt)
    return `scrypt$16384$8$5$${salt}$${hash.toString("hex")}`
}
async function password_matches(password: unknown, encoded: string | null): Promise<boolean> {
    if (typeof password !== "string" || !password || password.length > 1024) return false
    const valid = !!encoded && /^scrypt\$16384\$8\$5\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(encoded)
    const [, , , , salt, expected] = (
        valid ? encoded! : "scrypt$16384$8$5$" + "0".repeat(32) + "$" + "0".repeat(64)
    ).split("$")
    const actual = await derive(password, salt)
    return timingSafeEqual(actual, Buffer.from(expected, "hex")) && valid
}
async function rate_limit(request: Request, env: Work_Env, address: string): Promise<boolean> {
    const now = Date.now(),
        bucket = Math.floor(now / 600000)
    for (const [identity, limit] of [
        [`ip:${request.headers.get("cf-connecting-ip") ?? "local"}`, 50],
        [`address:${address}`, 10]
    ] as const) {
        const key = await auth_hash(`${bucket}:${identity}`)
        const result = await env
            .DB!.prepare(
                "INSERT INTO auth_login_limits (key, attempts, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1 RETURNING attempts"
            )
            .bind(key, now + 600000)
            .first<{ attempts: number }>()
        if (!result || result.attempts > limit) return false
    }
    await env.DB!.prepare("DELETE FROM auth_login_limits WHERE expires_at < ?").bind(now).run()
    return true
}
async function signed_in(request: Request, env: Work_Env, subject: string, version: string): Promise<Response> {
    const refresh = random(),
        now = Date.now()
    await env
        .DB!.prepare(
            "INSERT INTO auth_sessions (token_hash, subject, created_at, last_seen, local_credential) VALUES (?, ?, ?, ?, ?)"
        )
        .bind(await auth_hash(refresh), subject, now, now, version)
        .run()
    const previous = session_token(request)
    if (previous) {
        const old = await read_session(request, env),
            hash = await auth_hash(previous)
        await env.DB!.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(hash).run()
        if (old)
            await Promise.all([revoke_server_session(env, old.subject, hash), realtime_revoke(env, old.subject, hash)])
    }
    const response = reply({ signed_in: true })
    response.headers.append("set-cookie", cookie(session_cookie, refresh, session_lifetime / 1000))
    response.headers.append("set-cookie", cookie(access_cookie, "", 0))
    return response
}
export async function accounts_route(request:Request,env:Work_Env):Promise<Response>{
    try{return await account_route(request,env)}catch(error){
        if(error instanceof Password_Busy)return api_error("busy","Sign-in is busy; try again shortly",429)
        throw error
    }
}
async function account_route(request: Request, env: Work_Env): Promise<Response> {
    const url = new URL(request.url),
        path = url.pathname.slice("/api/_/auth/accounts".length)
    if (request.method !== "POST") return api_error("method_not_allowed", "Use POST", 405)
    if (
        (url.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(url.hostname)) ||
        request.headers.get("origin") !== url.origin ||
        request.headers.get("x-jazu-work") !== "1"
    )
        return api_error("forbidden", "Use this site's account dialog", 403)
    let data: Record<string, any>
    try {
        data = await bounded_json(request)
    } catch {
        return api_error("invalid_request", "Invalid account request", 400)
    }
    if (path === "/login" || path === "/enroll") {
        const address = typeof data.address === "string" ? data.address.toLowerCase().trim() : ""
        if (
            !(await rate_limit(
                request,
                env,
                path === "/enroll"
                    ? `invite:${await auth_hash(typeof data.token === "string" ? data.token : "")}`
                    : address
            ))
        )
            return api_error("rate_limited", "Too many attempts; try again in ten minutes", 429)
        if (path === "/enroll") {
            if (
                !valid_password(data.password) ||
                typeof data.token !== "string" ||
                !/^[A-Za-z0-9_-]{43}$/.test(data.token)
            )
                return api_error(
                    "invalid_request",
                    "Use a valid invitation and a password of 15 to 1024 characters",
                    400
                )
            const invite=await env.DB!.prepare("SELECT a.subject FROM auth_account_invites i JOIN auth_accounts a ON a.subject = i.subject WHERE i.token_hash = ? AND i.expires_at > ? AND a.disabled = 0 AND a.password_hash IS NULL").bind(await auth_hash(data.token),Date.now()).first<{subject:string}>()
            if(!invite)return api_error("invalid_invitation","Invitation expired or already used",400)
            const hash = await account_password(data.password),
                version = random()
            const account = await env
                .DB!.prepare(
                    "UPDATE auth_accounts SET password_hash = ?, version = ? WHERE disabled = 0 AND password_hash IS NULL AND subject IN (SELECT subject FROM auth_account_invites WHERE token_hash = ? AND expires_at > ?) RETURNING subject"
                )
                .bind(hash, version, await auth_hash(data.token), Date.now())
                .first<{ subject: string }>()
            if (!account) return api_error("invalid_invitation", "Invitation expired or already used", 400)
            await env.DB!.prepare("DELETE FROM auth_account_invites WHERE subject = ?").bind(account.subject).run()
            return signed_in(request, env, account.subject, version)
        }
        const account = account_address(address)
            ? await env
                  .DB!.prepare(
                      "SELECT subject, password_hash, version FROM auth_accounts WHERE address = ? AND disabled = 0"
                  )
                  .bind(address)
                  .first<{ subject: string; password_hash: string | null; version: string }>()
            : null
        if (!(await password_matches(data.password, account?.password_hash ?? null)) || !account)
            return api_error("invalid_login", "Unable to sign in with those credentials", 401)
        return signed_in(request, env, account.subject, account.version)
    }
    const session = await read_session(request, env)
    if (!session || !valid_csrf(request, session))
        return api_error("forbidden", "Sign in and refresh your account menu", 403)
    if (!(await recent_auth(request, env, session)))
        return api_error("step_up_required", "Verify your passkey or sign in again", 403)
    if (path === "/invite") {
        const actor = compute_actor(session, env),
            catalog = await resource_catalog(env)
        if (session.role !== "owner" && !catalog.resources.some((resource) => manages_resource(resource, actor)))
            return api_error("forbidden", "Only resource owners may invite accounts", 403)
        const address = typeof data.address === "string" ? data.address.trim().toLowerCase() : "",
            domain = url.hostname
        if (!account_address(address) || ![domain, `ppl.${domain}`].includes(address.split("@")[1]))
            return api_error("invalid_account", "Use an address on this domain or its ppl subdomain", 400)
        if (
            catalog.resources.some(
                (resource) =>
                    (resource.policy.owners?.includes(address) ||
                        Object.hasOwn(resource.policy.members ?? {}, address)) &&
                    !manages_resource(resource, actor)
            )
        )
            return api_error(
                "forbidden",
                "Only the owners of resources naming this unclaimed account may enroll it; use local administration for recovery",
                403
            )
        if (!env.DB!.batch) return api_error("unavailable", "Account creation unavailable", 503)
        const subject = `jazu:${crypto.randomUUID()}`,
            version = random(),
            token = random()
        try {
            await env.DB!.batch([
                env
                    .DB!.prepare("INSERT INTO auth_users (subject, email, name, created_at) VALUES (?, ?, ?, ?)")
                    .bind(
                        subject,
                        address,
                        typeof data.name === "string" && data.name.trim()
                            ? data.name.trim().slice(0, 200)
                            : address.split("@")[0],
                        Date.now()
                    ),
                env
                    .DB!.prepare("INSERT INTO auth_accounts (subject, address, version) VALUES (?, ?, ?)")
                    .bind(subject, address, version),
                env
                    .DB!.prepare("INSERT INTO auth_account_invites (token_hash, subject, expires_at) VALUES (?, ?, ?)")
                    .bind(await auth_hash(token), subject, Date.now() + 86400000)
            ])
        } catch {
            return api_error(
                "account_exists",
                "That account address is already reserved; existing accounts cannot be reassigned",
                409
            )
        }
        return reply(
            { address, subject, enrollment_url: `${url.origin}/desk#jazu-invite=${token}`, expires_in: 86400 },
            201
        )
    }
    if (path === "/password") {
        if (!session.subject.startsWith("jazu:") || !valid_password(data.password))
            return api_error("invalid_request", "Use a password of 15 to 1024 characters", 400)
        if (!(await rate_limit(request, env, session.email)))
            return api_error("rate_limited", "Too many attempts; try again later", 429)
        const account = await env
            .DB!.prepare("SELECT password_hash, version FROM auth_accounts WHERE subject = ? AND disabled = 0")
            .bind(session.subject)
            .first<{ password_hash: string; version: string }>()
        if (!account || !(await password_matches(data.previous, account.password_hash)))
            return api_error("invalid_login", "Current password did not match", 401)
        const version = random(),
            updated = await env
                .DB!.prepare(
                    "UPDATE auth_accounts SET password_hash = ?, version = ? WHERE subject = ? AND version = ? RETURNING subject"
                )
                .bind(await account_password(data.password), version, session.subject, account.version)
                .first<{ subject: string }>()
        if (!updated) return api_error("conflict", "Account changed; sign in again", 409)
        await env.DB!.prepare("DELETE FROM auth_sessions WHERE subject = ?").bind(session.subject).run()
        await Promise.all([revoke_server_session(env, session.subject), realtime_revoke(env, session.subject)])
        return signed_in(request, env, session.subject, version)
    }
    return api_error("not_found", "Unknown account operation", 404)
}
