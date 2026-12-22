/** One process per plugin service, so a failing or hanging plugin cannot take the editor down. */
import { pathToFileURL } from "node:url"

const [bundle] = process.argv.slice(2)
const module = import(pathToFileURL(bundle).href)

process.on("message", (message: { id: number, method: string, params: unknown, context: { plugin: string, data: string, user: string, uploads: Record<string, string> } }) => {
    void (async () => {
        const { methods } = await module
        if (!methods || !Object.hasOwn(methods, message.method) || typeof methods[message.method] !== "function") throw new Error(`Unknown plugin method "${message.method}"`)
        const { uploads, ...context } = message.context
        const result = await methods[message.method](message.params, { ...context, upload: (id: string) => { if (!Object.hasOwn(uploads, id)) throw new Error("Unknown upload"); return uploads[id] } })
        process.send?.({ id: message.id, result: result ?? null })
    })().catch(error => process.send?.({ id: message.id, error: String(error?.message ?? error).slice(0, 2000) }))
})
process.on("disconnect", () => process.exit(0))
