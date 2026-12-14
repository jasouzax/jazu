/* A restarting Chromium network service can fail the first local navigation. */
import { setTimeout as delay } from "node:timers/promises"

export async function load_desktop(window: { loadURL(url: string): Promise<unknown>, isDestroyed(): boolean }, url: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
        try { await window.loadURL(url); return }
        catch (error) {
            const code = error && typeof error === "object" && "code" in error ? error.code : undefined
            if (window.isDestroyed() || attempt >= 3 || !["ERR_FAILED", "ERR_CONNECTION_RESET", "ERR_CONNECTION_CLOSED", "ERR_NETWORK_CHANGED"].includes(String(code))) throw error
            console.warn(`Desktop connection interrupted (${code}); retrying startup (${attempt + 1}/3)`)
            await delay(500 * (attempt + 1))
            if (window.isDestroyed()) throw error
        }
    }
}
