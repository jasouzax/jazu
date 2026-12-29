/* Canonical page URLs avoid boot redirects aborting startup; transient network failures have bounded retries. */
import { setTimeout as delay } from "node:timers/promises"

export async function load_desktop(window: { loadURL(url: string): Promise<unknown>, isDestroyed(): boolean }, url: string): Promise<void> {
    const address = new URL(url), last = address.pathname.slice(address.pathname.lastIndexOf("/") + 1)
    if (last && !last.includes(".")) address.pathname += "/"
    for (let attempt = 0; ; attempt++) {
        try { await window.loadURL(address.href); return }
        catch (error) {
            const code = error && typeof error === "object" && "code" in error ? error.code : undefined
            if (window.isDestroyed() || attempt >= 3 || !["ERR_FAILED", "ERR_CONNECTION_RESET", "ERR_CONNECTION_CLOSED", "ERR_NETWORK_CHANGED"].includes(String(code))) throw error
            console.warn(`Desktop connection interrupted (${code}); retrying startup (${attempt + 1}/3)`)
            await delay(500 * (attempt + 1))
            if (window.isDestroyed()) throw error
        }
    }
}
