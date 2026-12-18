/* Local credentials stay in the Node process; only public identities reach Workers. */
import { readFileSync } from "node:fs"
import { parseEnv, promisify } from "node:util"
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto"
import type { Host_Identity } from "./identity.ts"
const derive = promisify(scrypt)
export async function hash_password(password: string): Promise<string> {
    const salt = randomBytes(16).toString("hex")
    return ["scrypt", salt, (await derive(password, salt, 64) as Buffer).toString("hex")].join("$")
}
export type Local_Account = Host_Identity & { role: "owner" | "client", version: string, hash: string }
export function parse_accounts(values: Record<string, string | undefined>, uid: number | undefined): Local_Account[] {
    if (uid === 0) return []
    const accounts: Local_Account[] = []
    for (const key of ["ADMIN", "USER"] as const) {
        const value = values[key]
        if (value === undefined) continue
        const colon = value.indexOf(":"), username = value.slice(0, colon), hash = value.slice(colon + 1)
        const parts = hash.split("$")
        if (colon < 1 || !/^[A-Za-z0-9_.-]{1,64}$/.test(username) || parts.length !== 3 || parts[0] !== "scrypt" || !/^[a-f0-9]{32}$/.test(parts[1]) || !/^[a-f0-9]{128}$/.test(parts[2])) throw new Error("Invalid " + key + ": expected username:scrypt$salt$hash")
        if (accounts.some(account => account.username === username)) throw new Error("ADMIN and USER must have different usernames")
        accounts.push({ subject: "host:local:" + key.toLowerCase() + ":" + createHash("sha256").update(username).digest("hex"), version: createHash("sha256").update(value).digest("hex"), username, email: username + "@localhost", name: username, role: key === "ADMIN" ? "owner" : "client", hash })
    }
    return accounts
}
export function local_accounts(): Local_Account[] {
    if (process.geteuid?.() === 0 || !process.env.JAZU_ENV_FILE) return []
    return parse_accounts(parseEnv(readFileSync(process.env.JAZU_ENV_FILE, "utf8")), process.geteuid?.())
}
export function account_authenticator(accounts: Local_Account[], now = Date.now): (request: Request) => Promise<Response> {
    let failures = 0, until = 0, busy = false
    return async request => {
        if (request.method !== "POST" || new URL(request.url).pathname !== "/verify") return new Response(null, { status: 404 })
        if (busy || until > now()) return new Response(null, { status: 429 })
        busy = true
        const reader = request.body?.getReader()
        try {
            if (!reader) return new Response(null, { status: 400 })
            let body = "", size = 0
            const decoder = new TextDecoder()
            for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 8192) return new Response(null, { status: 413 }); body += decoder.decode(value, { stream: true }) }
            body += decoder.decode()
            const data = JSON.parse(body)
            const account = accounts.find(value => value.username === data.username)
            let valid = false
            if (typeof data.password === "string" && data.password.length > 0 && data.password.length <= 1024 && !data.password.includes(String.fromCharCode(0))) {
                const [, salt, expected] = (account ?? accounts[0]).hash.split("$")
                const actual = await derive(data.password, salt, 64) as Buffer
                valid = timingSafeEqual(actual, Buffer.from(expected, "hex")) && Boolean(account)
            }
            if (!valid || !account) { if (++failures >= 5) { until = now() + 30000; failures = 0 }; return new Response(null, { status: 401 }) }
            failures = 0
            const { hash, ...identity } = account
            return Response.json({ ...identity, remember: data.remember === true })
        } catch { return new Response(null, { status: 400 }) }
        finally { busy = false; await reader?.cancel() }
    }
}
