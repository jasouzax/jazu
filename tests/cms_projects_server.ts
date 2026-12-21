/** Static browser-fixture server bypasses private host accounts and local service state. */
import { resolve } from "node:path"
import { serve } from "../src/action/serve/http.ts"
const server = serve(resolve("dist-review"), 8125, "127.0.0.1")
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { server.close(); server.closeAllConnections() })
