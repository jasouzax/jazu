// Lazy registration only: command parsing and utilities execute in compiled WASM.

import { register_wasm, registered_programs } from "../kernel/wasm_host.ts"
import type { wasm_image } from "../kernel/wasm_protocol.ts"
import { user_programs } from "../work/users.ts"
import { site_url } from "../site/root.ts"
import { command_owners } from "../../shared/desk/programs.ts"
import { network_programs } from "../work/network.ts"
import { git_program } from "../work/git.ts"

const load = (): Promise<void> => fetch(site_url("/assets/wasm/manifest.json"), { cache: "no-cache" }).then(async response => {
    if (!response.ok) throw new Error(`Cannot load executable manifest: ${response.status}`)
    const images: wasm_image[] = await response.json()
    command_owners(images, true)
    for (const image of images) register_wasm(Object.fromEntries(Object.entries(image).map(([key, value]) => [key, typeof value === "string" ? site_url(value) : value])) as wasm_image)
    Object.assign(registered_programs, user_programs, network_programs, { git: git_program })
})
// A failed first attempt (for example before the dist folder was connected on file://) must not be remembered forever.
const shell = { programs: registered_programs, ready: load(), register_wasm, retry(): Promise<void> { return shell.ready = load() } }
shell.ready.catch(() => {})
;(window as Window & { jazu_desk_shell?: unknown }).jazu_desk_shell = shell
