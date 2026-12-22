/* Holds what the session bus bridge reports until the page asks for it. */
import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import type { Native_Session } from "../../../shared/host/desktop.ts"
import { icon_data } from "./apps.ts"

export function session_bridge(script: string) {
    const notices = new Map<number, Native_Session["notices"][number]>()
    let icons: { id: string, title: string, name: string, image?: string }[] = [], error = ""
    const child = spawn("python3", [script], { stdio: "pipe" })
    child.on("error", failure => { error = failure.message })
    child.stdin.on("error", () => {})
    child.stderr.on("data", bytes => { error = String(bytes).trim().split("\n").at(-1)!.slice(0, 300); process.stderr.write(bytes) })
    createInterface({ input: child.stdout }).on("line", line => {
        try {
            const message = JSON.parse(line)
            if (message.type === "notice") { notices.delete(message.id); notices.set(message.id, message); if (notices.size > 50) notices.delete(notices.keys().next().value!) }
            else if (message.type === "closed") notices.delete(message.id)
            else if (message.type === "icons") icons = message.items
        } catch { console.warn("Invalid session bridge line") }
    })
    return {
        async state(): Promise<Native_Session> {
            return { notices: [...notices.values()], icons: await Promise.all(icons.map(async item => ({ id: item.id, title: item.title, image: item.image ?? (item.name ? await icon_data(item.name) : undefined) }))), ...(error ? { error } : {}) }
        },
        act(kind: "activate" | "invoke" | "close", id: string): void {
            if (kind !== "activate") notices.delete(Number(id))
            child.stdin.write(JSON.stringify({ kind, id }) + "\n")
        },
        dispose: () => { child.kill() }
    }
}
