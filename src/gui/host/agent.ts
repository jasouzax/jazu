/*
 * The Host Computer's automation in Electron's main process: bridges one page to the automation runtime that `jazu gui` builds beside main.cjs.
 *
 * Entities
 *   host_agent   one per desktop window; loads automation.cjs on the first page that asks, so a desktop that never runs a script loads nothing
 *
 * Responsibilities
 *   Frames of the server protocol travel as {type:"agent"} envelopes over the already pinned jazu-host channel.
 *   Binary pictures and sound are counted until the page acknowledges them: a slow page gets fewer pictures, never a growing queue.
 *   Everything a script started ends with the window: hidden script windows must not keep the app alive.
 * Limits
 *   src/gui never imports src/server: the runtime is loaded by path and typed by shared/host/agent.ts.
 */
import { existsSync } from "node:fs"
import { join } from "node:path"
import type { BrowserWindow } from "electron"
import { parse_agent_envelope, type Create_Host_Automation, type Host_Automation, type Host_Automation_Options } from "../../../shared/host/agent.ts"
import type { Host_Fs } from "../../../shared/host/computer.ts"

export const automation_file = (directory: string) => join(directory, "automation.cjs")
export const has_automation = (directory: string) => existsSync(automation_file(directory))

// A page load ends the page's connection to the automation; an in-place navigation (history.pushState, a hash change) keeps the same page and its connection
export const navigation_detaches = (in_place: boolean, main_frame: boolean): boolean => main_frame && !in_place

export type Host_Agent = { receive(message: unknown): boolean, detach(): void, dispose(): Promise<void> }

export function host_agent(window: BrowserWindow, directory: string, host: Host_Fs, load: Create_Host_Automation = defaults(directory), browser_session?: Host_Automation_Options["browser_session"]): Host_Agent {
    let automation: Promise<Host_Automation> | null = null
    let attached = false
    let queued = 0
    const send = (message: unknown) => { if (!window.isDestroyed()) window.webContents.send("jazu-host", message) }
    const output = {
        text: (data: string) => send({ type: "agent_text", data }),
        binary: (data: Uint8Array) => { queued += data.byteLength; send({ type: "agent_binary", data }) },
        buffered: () => queued,
    }
    const get = () => automation ??= load({
        root: process.cwd(), directory, native_path: virtual => host.native(virtual),
        user_data: join(directory, "host-web"),
        browser_session,
    })
    const detach = () => { if (!attached) return; attached = false; queued = 0; void automation?.then(item => item.detach(), () => {}) }
    return {
        receive(message) {
            const envelope = parse_agent_envelope(message)
            if (!envelope) return false
            switch (envelope.op) {
                case "open":
                    detach(); attached = true; queued = 0
                    get().then(item => { if (!attached) return; send({ type: "agent_open" }); item.attach(output) }, error => { attached = false; send({ type: "agent_error", message: error instanceof Error ? error.message : String(error) }) })
                    break
                case "send": if (attached) void get().then(item => item.receive(envelope.data), () => {}); break
                case "ack": queued = Math.max(0, queued - envelope.bytes); break
                case "close": detach(); send({ type: "agent_closed" }); break
            }
            return true
        },
        detach,
        async dispose() { detach(); const item = await automation?.catch(() => null); automation = null; await item?.dispose() },
    }
}

function defaults(directory: string): Create_Host_Automation {
    return async options => {
        const file = automation_file(directory)
        if (!existsSync(file)) throw new Error("This desktop build has no automation runtime")
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const module = require(file) as { create_host_automation: Create_Host_Automation }
        return module.create_host_automation(options)
    }
}
