/** One locally published Git module for history and shell operations, including its lexical Buffer shim. */
import { site_root, site_url } from "../site/root.ts"
let reader: Promise<typeof import("../menu/version/local_history.ts")> | null = null
export function load_git_tools(): NonNullable<typeof reader> {
    return reader ??= fetch(site_url("/assets/git-history.json"), { cache: "no-cache" }).then(async response => {
        if (!response.ok) throw new Error("Repository tools unavailable")
        const { module } = await response.json(), url = new URL(site_url(module), location.href)
        if (url.origin !== location.origin || !url.pathname.startsWith(new URL("assets/runtime/git_history.", site_root()).pathname)) throw new Error("Invalid repository tools")
        return import(url.href)
    }).catch(error => { reader = null; throw error })
}
