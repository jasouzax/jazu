/*
 * The Host Computer: the machine the desktop runs on, as one more compute beside the Shared Computer.
 *
 * Entities
 *   sync_host_computer   registers (or refreshes) the compute and, on Windows, one child filesystem per drive
 *   forget_host_computer removes them again (leaving the desk page)
 * Responsibilities
 *   Files: "/" is the computer itself; on Windows it lists the drives (C:, D:, ...), which are also child filesystems of the compute.
 *   Terminals start the host shell (cmd on Windows) and scripts/sites run in the desktop's own automation (see ./agent.ts).
 *   The compute is selected first in a new tab session, as the native filesystem used to be; the Shared Computer stays one click away.
 * Limits
 *   Registered by Electron or the authenticated hosting-service channel; drives are polled while the desk is shown.
 */
import type { Desktop_Info, Desktop_Request, Host_Drive } from "../../shared/host/desktop.ts"
import type { Fs_Result } from "../../shared/protocol/wire.ts"
import { prefer_compute, register_compute, selected_compute } from "../menu/computes.ts"
import { remote_directory, type Fs_Client } from "../server/fs.ts"
import { text } from "../index.ts"
import { host_compute_id, is_host_compute } from "./agent.ts"

type Request = <T>(request: Desktop_Request) => Promise<T>

let release_host: (() => void) | null = null
const release_drives = new Map<string, () => void>()
let drive_names = ""
let poll: number | undefined
// The host compute or drive that was selected when the desk page was left: page navigation must not drop it
let remembered = ""

export const drive_compute_id = (drive: Host_Drive) => `${host_compute_id}:${drive.name.replace(":", "").toLowerCase()}`

export async function sync_host_computer(info: Desktop_Info, request: Request): Promise<void> {
    const client: Fs_Client = { fs: value => request<Fs_Result>({ op: "fs", request: value }) }
    if (!release_host) {
        release_host = register_compute(host_compute_id, text("host_computer"), remote_directory(client), "server", false, { home: info.home, real: true, detail: [info.hostname, info.platform, info.shell].filter(Boolean).join(" · ") })
        console.info("Host Computer registered", info.layout, (info.drives ?? []).map(drive => drive.name).join(" "))
    }
    apply_drives(info.drives ?? [], client)
    if (remembered) { try { sessionStorage.setItem("jazu:compute", remembered) } catch { /* private mode */ } }
    const wanted = remembered || host_compute_id
    remembered = ""
    if (info.layout === "computer" && poll === undefined) {
        poll = window.setInterval(() => {
            if (document.hidden) return
            void request<Host_Drive[]>({ op: "drives" }).then(drives => apply_drives(drives, client), () => {})
        }, 10_000)
    }
    await prefer_compute(wanted)
}

function apply_drives(drives: Host_Drive[], client: Fs_Client): void {
    const names = drives.map(drive => drive.name).join(",")
    if (names === drive_names) return
    drive_names = names
    const wanted = new Set(drives.map(drive_compute_id))
    for (const [id, release] of [...release_drives]) if (!wanted.has(id)) { release(); release_drives.delete(id) }
    for (const drive of drives) {
        const id = drive_compute_id(drive)
        if (release_drives.has(id)) continue
        // A drive is the directory "/C:" of the computer, opened as a filesystem of its own
        release_drives.set(id, register_compute(id, drive.name, remote_directory(client, `/${drive.name}`, drive.name), "filesystem", false, { parent: host_compute_id, home: "/" }))
    }
}

export function forget_host_computer(): void {
    if (release_host && is_host_compute(selected_compute())) remembered = selected_compute()
    if (poll !== undefined) { clearInterval(poll); poll = undefined }
    for (const release of release_drives.values()) release()
    release_drives.clear(); drive_names = ""
    release_host?.(); release_host = null
}
