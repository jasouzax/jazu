/** The authenticated hosting service exposes the same whole-machine layout as the desktop. */
import { homedir, hostname, userInfo } from "node:os"
import { create_host_fs, host_layout } from "../../../shared/host/computer.ts"
import type { Desktop_Info } from "../../../shared/host/desktop.ts"

export function local_host(env: NodeJS.ProcessEnv) {
    if (env.JAZU_LOCAL_HOST !== "1") return undefined
    const host = create_host_fs(host_layout(process.platform, env.JAZU_APP_ROOT))
    return {
        host,
        async info(): Promise<Desktop_Info> {
            let home = "/"; try { home = host.virtual(homedir()) } catch { /* confined service root */ }
            return { platform: process.platform, home, root: host.layout.kind === "directory" ? host.layout.root : "/", user: userInfo().username, hostname: hostname(), layout: host.layout.kind, drives: host.layout.kind === "computer" ? await host.drives() : [], shell: process.env.JAZU_HOST_SHELL || (process.platform === "win32" ? "cmd.exe" : process.env.SHELL || "/bin/sh"), wm: null, audio: false, input: false, views: false, agent: true }
        },
    }
}
