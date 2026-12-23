/*
 * The desk's client for the browser's pages: reads a page's data and makes changes, through the hub, for one computer.
 * Changes carry the session's CSRF value, the same as the other desk writes; the hub checks it.
 */
import { work_api } from "../work/session.ts"
import { get_auth } from "../work/sign.ts"
import { browser_api_path, browser_change_path, type browser_page_target } from "../../shared/browser/page_url.ts"

export type Browser_Target = { computer: string, node?: string }
export type Browser_Data = {
    read(page: browser_page_target, query?: string): Promise<any>
    change(change: Record<string, unknown>): Promise<void>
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
