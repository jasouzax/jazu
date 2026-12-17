/* Provider responses never reach logs: error bodies can include private configuration. */
export class Cloud_Error extends Error {
    constructor(readonly status: number, label: string) { super(`Cloudflare ${label} failed (${status}); check the bootstrap token's permissions and resource scope`) }
}
export function cloud_api(token: string, request: typeof fetch = fetch) {
    const get = async <T>(path: string, label: string, init: RequestInit = {}): Promise<T> => {
        const response = await request(`https://api.cloudflare.com/client/v4${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, redirect: "error", signal: AbortSignal.timeout(30000) })
        const body = await response.json().catch(() => null) as { success?: boolean, result?: T, result_info?: unknown } | null
        if (!response.ok || body?.success !== true) throw new Cloud_Error(response.status, label)
        return body as T // Internal envelope; result() and list() expose only checked results.
    }
    return {
        async result<T>(path: string, label: string, init?: RequestInit): Promise<T> {
            return (await get<{ result: T }>(path, label, init)).result
        },
        async optional<T>(path: string, label: string): Promise<T | undefined> {
            try { return await this.result<T>(path, label) } catch (error) { if (error instanceof Cloud_Error && error.status === 404) return undefined; throw error }
        },
        async list<T>(path: string, label: string, field?: string): Promise<T[]> {
            const values: T[] = [], seen = new Set<string>(), page_size = path.includes("/pages/") ? 10 : 100; let cursor = ""
            for (let page = 1; page <= 1000; page++) {
                const query = new URLSearchParams({ per_page: String(page_size), page: String(page), ...(cursor ? { cursor } : {}) })
                const data = await get<{ result: T[] | Record<string, T[]>, result_info?: { total_pages?: number, total_count?: number, cursor?: string, cursors?: { after?: string } } }>(`${path}${path.includes("?") ? "&" : "?"}${query}`, label)
                const items = field ? (data.result as Record<string, T[]>)[field] : data.result
                if (!Array.isArray(items)) throw new Error(`Invalid Cloudflare ${label} listing`)
                values.push(...items)
                const grouped = data.result as unknown as { cursor?: string, truncated?: boolean }
                const next = data.result_info?.cursors?.after || data.result_info?.cursor || (grouped.truncated ? grouped.cursor : undefined)
                if (grouped.truncated && !next) throw new Error(`Incomplete Cloudflare ${label} cursor`)
                if (next) { if (seen.has(next)) throw new Error(`Repeated Cloudflare ${label} cursor`); seen.add(next); cursor = next }
                else {
                    const pages = data.result_info?.total_pages ?? (data.result_info?.total_count !== undefined ? Math.ceil(data.result_info.total_count / page_size) : undefined)
                    if (pages !== undefined ? page >= pages : items.length < page_size || Boolean(field)) return values
                    const fingerprint = JSON.stringify(items)
                    if (seen.has(fingerprint)) throw new Error(`Repeated Cloudflare ${label} page`)
                    seen.add(fingerprint)
                }
            }
            throw new Error(`Cloudflare ${label} listing exceeded its page limit`)
        },
    }
}
