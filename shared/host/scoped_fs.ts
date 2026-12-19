/* A virtual filesystem beneath one operator-selected native directory. */
import { resolve } from "node:path"
import { create_host_fs } from "./computer.ts"
import { Fs_Error } from "./fs.ts"
import { filesystem_allowed, type Rights } from "../resource_access.ts"
import type { Fs_Request, Fs_Result } from "../protocol/wire.ts"

export async function scoped_fs(
    root: string,
    rights: Pick<Rights, "read" | "write">,
    input: Fs_Request
): Promise<Fs_Result> {
    if (!filesystem_allowed(rights, input.op)) throw new Fs_Error("EACCES", "Operation not granted")
    for (const path of [input.path, ...("to" in input ? [input.to] : [])]) {
        if (
            typeof path !== "string" ||
            !path.startsWith("/") ||
            /[\\\x00-\x1f]/.test(path) ||
            path.split("/").some((part) => part === "." || part === "..")
        )
            throw new Fs_Error("EACCES", "Outside shared directory")
        if (
            process.platform === "win32" &&
            path
                .split("/")
                .some((part) => /[:*?"<>|]/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(part))
        )
            throw new Fs_Error("EACCES", "Invalid shared filename")
    }
    const result = await create_host_fs({ kind: "directory", root: resolve(root) }).fs(input)
    return result.op === "stat"
        ? { ...result, stat: { ...result.stat, writable: result.stat.writable && rights.write } }
        : result
}
