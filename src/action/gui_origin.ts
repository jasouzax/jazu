/*
 * The port of the desktop's web address, kept between starts.
 *
 * Entities
 *   saved_origin_port   the port saved by the last start ("0" when none was saved yet)
 *   save_origin_port    records the port a start actually got
 *
 * Why
 *   The browser keeps the computer catalog and the computers' files per origin (scheme, host and port). A new port on every
 *   start makes every saved computer unreachable, so the desktop reuses its port.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises"
import * as path from "node:path"

export function origin_port_file(root: string): string {
    return path.join(root, ".server", "desktop", "origin-port")
}

export async function saved_origin_port(root: string): Promise<string> {
    let text: string
    try { text = await readFile(origin_port_file(root), "utf8") }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return "0"; throw error }
    const port = text.trim()
    if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error(`Invalid saved desktop port in ${origin_port_file(root)}`)
    return port
}

export async function save_origin_port(root: string, port: string): Promise<void> {
    await mkdir(path.dirname(origin_port_file(root)), { recursive: true })
    await writeFile(origin_port_file(root), `${port}\n`)
}
