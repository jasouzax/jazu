/*
 * Compute-bound browser page clients. Native pages use the pinned desktop RPC; the remote client uses the existing hub API.
 * Remote writes carry the session's CSRF value, the same as the other desk writes; the hub checks it.
 */
import { work_api } from "../work/session.ts"
import { get_auth } from "../work/sign.ts"
import { browser_api_path, browser_change_path } from "../../shared/browser/page_url.ts"
import type { Browser_Data } from "../../shared/browser/data.ts"
import { desktop_request } from "../host/desktop.ts"
import { browser_picker } from "./browser_picker.ts"
import { browser_dialog } from "./browser_dialog.ts"

export type Browser_Target = { computer: string, node?: string }
export function native_browser_data(profile?: string, parent_profile?: string, signal?: AbortSignal): Browser_Data {
    const context = { profile, parent_profile }
    return {
        read: (page, query) => desktop_request({ op: "browser_read", ...context, page, query }),
        change: async change => { await desktop_request({ op: "browser_change", ...context, change }) },
        install: async () => { const paths = await browser_picker(true, false, signal); if (paths?.[0]) await desktop_request({ op: "browser_install", ...context, folder: paths[0] }) },
        confirm: async message => (await browser_dialog({ kind: "confirm", origin: "browser:///history", message }, signal)).accept,
    }
}

export function browser_data(target: Browser_Target): Browser_Data {
    return {
        confirm: async message => (await browser_dialog({ kind: "confirm", origin: "browser:///history", message })).accept,
        read: (page, query = "") => work_api(browser_api_path(page, target.computer, target.node, query), ""),
        change: async change => {
            const auth = await get_auth(true)
            await work_api(browser_change_path(target.computer, target.node), auth.csrf, change)
        },
    }
}
