/*
 * The automation browser without a Worker: the entry the desktop (src/gui) loads for its Host Computer.
 *
 * Entities
 *   create_host_automation   builds the window registry, script runner, API registry, site registry and Agent once, and serves one attached page
 *   Local_Link               the Link_Port of that page: frames go straight to the page instead of to a hub
 *
 * Responsibilities
 *   `jazu gui` compiles this file into the desktop runtime (automation.cjs); src/gui loads it by path and only knows the contract in shared/host/agent.ts.
 *   Scripts and sites run in the desktop's Electron process, so they outlive a page reload and end with the desktop window.
 *   Script keys are the page's virtual paths; `native_path` maps them to real files for reading and for __dirname.
 * Limits
 *   No auto-restart list, no hub, no APIs reachable from outside, no terminals and no file channel: the desktop has its own for those.
 *   Needs Electron and an app that is ready; it never changes the desktop's userData.
 */
import { parse } from "node:path"
import { Agent, type Link_Port } from "../link/agent.ts"
import { Api_Registry } from "../api/prototype.ts"
import { Script_Runner } from "./runner.ts"
import { Site_Registry } from "./sites.ts"
import { Web } from "./web.ts"
import { Window_Registry } from "./windows.ts"
import { read_text } from "../terminal/fs_channel.ts"
import { parse_host_frame, type Host_Automation, type Host_Automation_Options, type Host_Output } from "../../../shared/host/agent.ts"
import type { Agent_Message, Routed } from "../../../shared/protocol/wire.ts"
export { create_browser_records } from "./native.ts"

class Local_Link implements Link_Port {
    output: Host_Output | null = null
    get buffered(): number { return this.output?.buffered() ?? 0 }
    has_viewers(): boolean { return this.output !== null }
    send(message: Routed<Agent_Message>): boolean {
        if (!this.output) return false
        const { to: _to, ...plain } = message as Record<string, unknown>
        this.output.text(JSON.stringify(plain))
        return true
    }
    // There is no hub to publish APIs to or to answer for
    send_hub(): boolean { return false }
    send_binary(packet: Uint8Array): boolean {
        if (!this.output) return false
        this.output.binary(packet)
        return true
    }
}

export async function create_host_automation(options: Host_Automation_Options): Promise<Host_Automation> {
    Web.keep_alive = true
    Web.default_user_data = options.user_data
    Web.computer_session = options.browser_session
    const link = new Local_Link()
    const windows = new Window_Registry(options.directory)
    const apis = new Api_Registry()
    const runner = new Script_Runner({
        // The page names scripts by virtual path; the source comes from the real file (a script runs with the user's own rights anyway)
        read_source: async script_path => { const native = options.native_path(script_path); return read_text(parse(native).root || "/", native) },
        native_path: options.native_path,
        web_class: Web, apis, root: options.root,
    })
    runner.on("web", (script_path: string, web: Web) => windows.track(script_path, web))
    const sites = new Site_Registry({ make_web: (url, computer, parent_computer) => new Web(url, { computer, parent_computer }), windows })
    const agent = new Agent({
        link, runner, windows, sites, apis,
        pty: { handle: () => {}, close_all: () => {}, drop_peer: () => {} },
        fs_root: options.root,
        snapshot: async () => ({ text: "", taken_at: Date.now() }),
    })
    return {
        attach(output) { link.output = output; agent.handle({ t: "viewers", count: 1 }); output.text(JSON.stringify({ t: "welcome", node: "host", peer: "local", online: true })) },
        detach() { if (link.output) { link.output = null; agent.handle({ t: "viewers", count: 0 }) } },
        receive(frame) {
            const message = parse_host_frame(frame)
            if (message) agent.handle({ ...message, peer: "local" } as never)
        },
        async dispose() { link.output = null; await runner.shutdown(); await sites.close_all() },
    }
}
