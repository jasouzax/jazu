/* Chromium interaction bridge for embedded GUI views. Native-issued tokens bind replies to one live request.
 * Web pages never receive filesystem IPC. Only the trusted desk chooses paths, which Host_Fs confines again. */
import { clipboard, type WebContents, type ContextMenuParams } from "electron"
import type { Host_Fs } from "../../../shared/host/computer.ts"
import type { Browser_Dialog, View_Reply, View_Request } from "../../../shared/host/views.ts"
import { browser_address } from "./address.ts"
import { register_browser_interactions } from "../browser.ts"

type Reply = Extract<View_Request, { op: "dialog" | "pick" | "context" }>
export function browser_interactions(contents: WebContents, id: number, host: Host_Fs, send: (reply: View_Reply) => void, hide: () => void, resume: () => void, point: (x: number, y: number) => { x: number, y: number }) {
    let serial = 0, generation = 0, context: { token: number, params: ContextMenuParams } | null = null, ended = false
    const waiting = new Map<number, { resolve(value: Reply | null): void, timer: ReturnType<typeof setTimeout> }>()
    const finish = (token: number, reply: Reply | null) => { const pending = waiting.get(token); if (!pending) return; waiting.delete(token); clearTimeout(pending.timer); if (!reply) send({ type: "view_cancel", id, token }); pending.resolve(reply) }
    const clear = () => { generation++; if (context) send({ type: "view_cancel", id, token: context.token }); context = null; for (const token of [...waiting.keys()]) finish(token, null) }
    const ask = (request: (token: number) => View_Reply): Promise<Reply | null> => {
        if (ended || contents.isDestroyed() || waiting.size >= 8) return Promise.resolve(null)
        return new Promise(resolve => { const token = ++serial; waiting.set(token, { resolve, timer: setTimeout(() => finish(token, null), 120000) }); hide(); send(request(token)) })
    }
    const dialog = async (value: Browser_Dialog) => {
        const result = await ask(token => ({ type: "view_dialog", id, token, dialog: value }))
        return result?.op === "dialog" ? result : null
    }
    const pick = async (directory: boolean, multiple: boolean) => {
        const result = await ask(token => ({ type: "view_picker", id, token, directory, multiple }))
        if (result?.op !== "pick" || !result.paths?.length) return null
        if ((!multiple || directory) && result.paths.length !== 1) throw new Error("Select one path")
        const paths: string[] = []
        for (const path of result.paths) {
            const stat = await host.fs({ op: "stat", path })
            if (stat.op !== "stat" || stat.stat.kind !== (directory ? "dir" : "file")) throw new Error("Selected path has the wrong type")
            paths.push(host.native(path))
        }
        return paths
    }
    const command = (method: string, params: object = {}) => contents.debugger.sendCommand(method, params)
    const report = (error: unknown) => { if (!ended) send({ type: "view_error", id, message: error instanceof Error ? error.message : String(error) }) }
    const message = async (_event: Electron.Event, method: string, params: any) => {
        const current = generation
        if (method === "Page.javascriptDialogClosed") clear()
        if (method === "Page.javascriptDialogOpening") {
            const result = await dialog({ kind: params.type, message: String(params.message), origin: String(params.url), initial: params.defaultPrompt })
            if (!ended && current === generation) await command("Page.handleJavaScriptDialog", { accept: result?.accept ?? false, promptText: result?.value ?? "" })
        }
        if (method === "Page.fileChooserOpened") {
            let directory = /folder|directory/i.test(String(params.type)), paths: string[] | null = null
            try {
                if (params.backendNodeId) {
                    const { node } = await command("DOM.describeNode", { backendNodeId: params.backendNodeId })
                    directory = (node.attributes ?? []).includes("webkitdirectory")
                }
                paths = await pick(directory, params.mode === "selectMultiple")
            } catch (error) { report(error) }
            if (ended || current !== generation) return
            // Directory enumeration is asynchronous. Restore the source before giving Chromium the selection, so focus/visibility restoration cannot cancel it.
            if (paths) resume()
            if (params.requestId) await command("Page.handleFileChooser", { requestId: params.requestId, action: paths ? "accept" : "cancel", ...(paths ? { paths } : {}) })
            else if (params.backendNodeId) await command("DOM.setFileInputFiles", { backendNodeId: params.backendNodeId, files: paths ?? [] })
            else throw new Error("This Chromium version cannot handle this file picker without a native dialog")
        }
    }
    const on_message = (event: Electron.Event, method: string, params: object) => { void message(event, method, params).catch(report) }
    contents.debugger.attach("1.3")
    contents.debugger.on("message", on_message)
    const ready = command("Page.enable").then(() => command("Page.setInterceptFileChooserDialog", { enabled: true })).then(() => {})
    register_browser_interactions(contents, async () => (await pick(true, false))?.[0] ?? null, async message => Boolean((await dialog({ kind: "permission", origin: contents.getURL(), message }))?.accept), dialog)
    const on_context = (_event: Electron.Event, params: ContextMenuParams) => {
        const token = ++serial; context = { token, params }; hide()
        send({ type: "view_context", id, token, context: { ...point(params.x, params.y), back: contents.navigationHistory.canGoBack(), forward: contents.navigationHistory.canGoForward(), copy: params.editFlags.canCopy, cut: params.editFlags.canCut, paste: params.editFlags.canPaste, editable: params.isEditable, link: params.linkURL, media: params.srcURL } })
    }
    contents.on("context-menu", on_context)
    const navigation = (_event: Electron.Event, _url: string, in_place: boolean, main: boolean) => { if (main && !in_place) clear() }
    contents.on("did-start-navigation", navigation)
    return {
        ready,
        async receive(request: Reply) {
            if (request.op !== "context") { finish(request.token, request); return }
            if (context?.token !== request.token || contents.isDestroyed()) return
            const params = context.params; context = null
            switch (request.action) {
                case "back": if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack(); break
                case "forward": if (contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward(); break
                case "reload": contents.reload(); break
                case "copy": if (params.editFlags.canCopy) contents.copy(); break
                case "cut": if (params.editFlags.canCut) contents.cut(); break
                case "paste": if (params.editFlags.canPaste) contents.paste(); break
                case "selectAll": contents.selectAll(); break
                case "copy_link": if (params.linkURL) clipboard.writeText(params.linkURL); break
                case "open_link": if (params.linkURL) send({ type: "view_popup", id, url: browser_address(params.linkURL) }); break
                case "download": if (params.srcURL || params.linkURL) contents.downloadURL(browser_address(params.srcURL || params.linkURL)); break
            }
        },
        close() { ended = true; clear(); contents.removeListener("context-menu", on_context); contents.removeListener("did-start-navigation", navigation); contents.debugger.removeListener("message", on_message); if (!contents.isDestroyed() && contents.debugger.isAttached()) contents.debugger.detach() },
    }
}
