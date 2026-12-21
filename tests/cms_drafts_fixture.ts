/** Disposable browser-test editor. Run with Node's normal TSX loader, independently of Playwright's JSX transform. */
import { createServer } from "node:http"
import { Editor } from "../src/server/editor/index.ts"

if (!process.send || !process.argv[2]) throw new Error("Private browser fixture requires an IPC parent and disposable root")
let published: unknown, builds = 0
const editor = new Editor(process.argv[2], async () => {
    builds++
    const data = await editor.command({ action: "preview", path: "/projects/private-draft-project", lang: "en", editor_user: "owner" }) as any
    published = data.payload
})
await editor.ready
const server = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json")
    try {
        if (request.url === "/published") { response.end(JSON.stringify({ published, builds })); return }
        const chunks: Buffer[] = []
        for await (const chunk of request) chunks.push(chunk)
        const data = await editor.command({ ...JSON.parse(Buffer.concat(chunks).toString()), editor_user: "owner" })
        response.end(JSON.stringify({ data }))
    } catch (error) { response.statusCode = 409; response.end(JSON.stringify({ error: { message: String(error) } })) }
})
server.listen(0, "127.0.0.1", () => process.send!({ port: (server.address() as { port: number }).port }))
process.once("disconnect", () => { server.closeAllConnections(); server.close(() => process.exit()) })
