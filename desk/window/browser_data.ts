/*
 * Compute-bound browser page clients. Native pages use the pinned desktop RPC; the remote client uses the existing hub API.
 * Remote writes carry the session's CSRF value, the same as the other desk writes; the hub checks it.
 */
import { work_api } from "../work/session.ts"
import { get_auth } from "../work/sign.ts"
import { browser_api_path, browser_change_path } from "../../shared/browser/page_url.ts"
import type { Browser_Data } from "../../shared/browser/data.ts"
import { desktop_request } from "../host/desktop.ts"

export type Browser_Target = { computer: string, node?: string }
export function native_browser_data(profile?: string, parent_profile?: string): Browser_Data {
    const context = { profile, parent_profile }
    return {
        read: (page, query) => desktop_request({ op: "browser_read", ...context, page, query }),
        change: async change => { await desktop_request({ op: "browser_change", ...context, change }) },
        install: async () => { await desktop_request({ op: "browser_install", ...context }) },
    }
}

export function browser_data(target: Browser_Target): Browser_Data {
    return {
        read: (page, query = "") => work_api(browser_api_path(page, target.computer, target.node, query), ""),
        change: async change => {
            const auth = await get_auth(true)
            await work_api(browser_change_path(target.computer, target.node), auth.csrf, change)
        },
    }
}
