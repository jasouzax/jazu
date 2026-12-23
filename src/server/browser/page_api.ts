/*
 * The node-side entry for the browser's page data: a request names the computer, the access level the hub decided, and the action.
 *
 * Entities
 *   records_directory   the directory of one computer's browser records under the node's state root
 *   handle_page_request reads a page or changes a record, checking the level again on the node
 *
 * Rules
 *   The node never trusts a level it cannot check against the action: no level means nothing is read or changed.
 *   A computer name is a plain name (letters, digits, dot, dash, underscore); anything else is refused before a path is built.
 */
import * as path from "node:path"
import type { Compute_Access } from "../../../shared/node_access.ts"
import { browser_page_names, browser_page_url, type browser_page_name } from "../../../shared/browser/page_url.ts"
import { read_browser_page, change_browser_page, type Page_Change, type Page_Result } from "./page_data.ts"

const computer_name = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/

export function records_directory(root: string, computer: string): string {
    if (!computer_name.test(computer) || computer.includes("..")) throw new Error("Invalid computer name")
    return path.join(root, "browser", "computers", computer)
}

export type Page_Request =
    | { computer: string, level: Compute_Access | null, action: "read", page: string, query?: string }
    | { computer: string, level: Compute_Access | null, action: "change", change: Page_Change }

export async function handle_page_request(root: string, request: Page_Request): Promise<Page_Result | { ok: true }> {
    const directory = records_directory(root, request.computer)
    if (request.action === "read") {
        if (!(browser_page_names as readonly string[]).includes(request.page) && request.page !== "index") return { ok: false, reason: "not_a_browser_page" }
        const url = browser_page_url(request.page as browser_page_name | "index") + (request.query ? `?q=${encodeURIComponent(request.query)}` : "")
        return read_browser_page(url, directory, { level: request.level })
    }
    await change_browser_page(request.change, directory, { level: request.level })
    return { ok: true }
}
