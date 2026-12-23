import { confirm_box } from "./cms_fields.ts"
import { text } from "../index.ts"
import { account_key, get_auth } from "../work/sign.ts"
import { site_page_path } from "./root.ts"
import { navigate } from "./spa.ts"
import { set_draft_payload } from "./drafts.ts"
import type { Editor_Command, Editor_Draft_Status } from "../../shared/content/editor.ts"

type Command = (input: Editor_Command, polling?: boolean, endpoint?: string) => Promise<any>
let started = false, endpoint = "", identity = "", generation = 0, busy = false, message = ""
let status: Editor_Draft_Status = { pending: 0, revision: "", projects: [], owner: false }
let send: Command
const t = (key: string) => text(`site_${key}`)
const address = (url = new URL(location.href)) => {
    const site = document.querySelector<HTMLElement>(".desk_site_map"), prefix = site?.dataset.sitePrefix || ""
    const path = site_page_path(url.pathname)
    return { path: prefix && path.startsWith(prefix + "/") ? path.slice(prefix.length) : path === prefix ? "/" : path, lang: site?.dataset.siteLang || document.documentElement.lang || "en" }
}

function paint(): void {
    document.querySelector(".site_drafts")?.remove()
    if (!identity || !status.pending) return
    const footer = document.querySelector(".site_foot")
    if (!footer) return
    const bar = document.createElement("span"), label = document.createElement("span")
    bar.className = "site_drafts"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", t("draft_pending").replace("{count}", String(status.pending)))
    label.setAttribute("role", "status"); label.textContent = message || t("draft_pending").replace("{count}", String(status.pending))
    bar.append(label)
    for (const action of ["publish", "discard"] as const) {
        const button = document.createElement("button"); button.type = "button"
        button.textContent = t(action === "publish" ? "publish" : "discard_drafts"); button.disabled = busy || status.publishing === true
        button.addEventListener("click", () => { void perform(action) })
        bar.append(button)
    }
    footer.append(bar)
}
function install(): void {
    const mine = generation
    set_draft_payload(status.pending ? async url => {
        try {
            const data = await send({ action: "preview", path: site_page_path(url.pathname), lang: address().lang }, false, endpoint)
            if (mine !== generation) return null
            return data?.payload || null
        } catch (error) {
            if (mine === generation) { message = error instanceof Error ? error.message : String(error); paint() }
            return null
        }
    } : undefined)
    paint()
}
export function saved_drafts(data: any, origin: string, user: string): void {
    if (!data?.draft || typeof data.pending !== "number" || !identity || user !== identity) return
    endpoint = origin; status = data; message = ""; generation++; install()
}
async function reload_public(): Promise<void> {
    let url = new URL(location.href)
    // A discarded new route has no published payload. Return to its nearest published parent.
    while (url.pathname !== "/") {
        const path = url.pathname.replace(/\/$/, "")
        const response = await fetch(`${path}/index.json`, { cache: "no-store", credentials: "same-origin" })
        if (response.ok) break
        url.pathname = path.slice(0, path.lastIndexOf("/")) || "/"
    }
    if (url.href !== location.href) history.replaceState(history.state, "", url)
    await navigate(url, false)
}
async function perform(action: "publish" | "discard"): Promise<void> {
    if (busy) return
    const cancel = document.documentElement.lang.startsWith("ja") ? "キャンセル" : "Cancel"
    if (action === "discard" && (!await confirm_box(t("discard_drafts_confirm"), t("discard_drafts"), cancel) || busy)) return
    const user = identity
    busy = true; message = t(action === "publish" ? "publishing" : "saving"); paint()
    try {
        await send({ action, ...address(), revision: status.revision }, false, endpoint)
        if (user !== identity) return
        message = ""; await reload_public()
    } catch (error) { message = error instanceof Error ? error.message : String(error) }
    finally { busy = false; paint() }
}
export function init_cms(command: Command, select_endpoint: () => string): void {
    if (started) return
    started = true; send = command
    const refresh = async () => {
        const mine = ++generation, auth = await get_auth(), next = account_key(auth)
        if (mine !== generation) return
        const changed = identity !== next, had_drafts = status.pending > 0
        identity = next
        if (changed) { endpoint = ""; status = { pending: 0, revision: "", projects: [], owner: false }; message = ""; set_draft_payload(); paint() }
        if (!next || auth.user?.step_up) { status = { pending: 0, revision: "", projects: [], owner: false }; set_draft_payload(); paint(); if (had_drafts) await reload_public(); return }
        endpoint ||= select_endpoint()
        try {
            const project = /^\/projects\/([^/]+)$/.exec(address().path)?.[1]
            const data = await send({ action: "drafts", ...address(), ...(project ? { project } : {}) }, false, endpoint)
            if (mine !== generation || typeof data?.pending !== "number") return
            endpoint = data.endpoint || endpoint; status = data; install()
            if (status.publishing) { setTimeout(() => { if (mine === generation) void refresh() }, 2000); return }
            if (!status.pending && had_drafts) await reload_public()
            else if (status.pending || changed && had_drafts) await navigate(new URL(location.href), false)
        } catch { if (changed && had_drafts) await reload_public() }
    }
    document.addEventListener("jazu:auth", () => { void refresh().catch(() => {}) })
    document.addEventListener("jazu:signed-out", () => {
        const pending = status.pending; generation++; identity = ""; endpoint = ""; status = { pending: 0, revision: "", projects: [], owner: false }
        set_draft_payload(); paint(); if (pending) void reload_public().catch(() => {})
    })
    document.addEventListener("jazu:page", paint)
    void refresh().catch(() => {})
}
