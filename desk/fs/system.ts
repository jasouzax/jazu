/** Virtual OS metadata belongs to filesystem creation, never to account-command recovery.
 * Existing provider files are authoritative. Only a genuine missing file is seeded;
 * permission, type and write failures propagate to the caller.
 */
import type { dir_handle } from "./opfs.ts"

export function system_files(options: { hostname?: string, account?: { name: string, home: string, email?: string } } = {}): Record<string, string> {
    const { account, hostname = "jasouza" } = options
    if (/[\r\n\0]/.test(hostname) || account && /[:\r\n\0]/.test(account.name + account.home)) throw new Error("Invalid virtual system identity")
    const signed_in = account?.email ? account : null
    return {
        passwd: ["root::0:0:Administrator:/root:/bin/sh", ...(signed_in ? [`${signed_in.name}::1000:1000:Signed-in user:${signed_in.home}:/bin/sh`] : []), "user::1000:1000:Browser user:/home/user:/bin/sh", ""].join("\n"),
        group: ["root:x:0:", ...(signed_in ? [`${signed_in.name}:x:1000:`] : []), "user:x:1000:", ""].join("\n"),
        "os-release": 'NAME=Jazu\nPRETTY_NAME="Jazu Browser Desktop"\nID=jazu\nVERSION_ID=0.12\n',
        hostname: `${hostname}\n`, shells: "/bin/sh\n/bin/ash\n",
    }
}

export async function seed_system_files(directory: dir_handle, files = system_files()): Promise<void> {
    for (const [name, content] of Object.entries(files)) {
        try { await directory.getFileHandle(name); continue }
        catch (error) { if ((error as { name?: string })?.name !== "NotFoundError") throw error }
        const file = await directory.getFileHandle(name, { create: true })
        if (!file.createWritable) throw new DOMException("System directory is read-only", "NoModificationAllowedError")
        const writer = await file.createWritable()
        await writer.write(content); await writer.close()
    }
}
