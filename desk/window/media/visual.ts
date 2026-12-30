/** Source-coordinate crop interaction and bounded live output; the image converter owns transform semantics. */
import { draw_image, image_crop } from "../../conversion/image.ts"
import { text } from "../../index.ts"
import type { Media_Draft } from "./editor.ts"

export function visual_editor(file: Blob, mime: string, draft: Media_Draft, signal: AbortSignal): HTMLElement {
    const root = document.createElement("section"), tools = document.createElement("div"), viewport = document.createElement("div"), stage = document.createElement("div")
    root.className = "desk_visual_editor"; tools.className = "desk_media_tools"; viewport.className = "desk_crop_viewport"; stage.className = "desk_crop_stage"
    const source = document.createElement("canvas"), result = document.createElement("canvas"), selection = document.createElement("div"), handle = document.createElement("button"), status = document.createElement("p")
    source.setAttribute("aria-label", text("media_source")); result.setAttribute("aria-label", text("media_live_preview"))
    selection.className = "desk_crop_selection"; selection.tabIndex = 0; selection.setAttribute("role", "group"); selection.setAttribute("aria-label", text("media_crop_move"))
    handle.type = "button"; handle.className = "desk_crop_handle"; handle.setAttribute("aria-label", text("media_crop_resize")); selection.append(handle)
    status.setAttribute("role", "status"); status.textContent = text("media_loading")
    const image = new Image(), url = URL.createObjectURL(file)
    let ready = false, zoom = 1
    const button = (key: string, action: () => void): void => {
        const node = document.createElement("button"); node.type = "button"; node.textContent = text(key); node.addEventListener("click", action, { signal }); tools.append(node)
    }
    const paint = (): void => {
        if (!ready || signal.aborted) return
        try {
            const crop = image_crop(image.naturalWidth, image.naturalHeight, draft.read().image_crop)
            stage.style.width = `${zoom * 100}%`
            selection.style.left = `${crop[0] / image.naturalWidth * 100}%`; selection.style.top = `${crop[1] / image.naturalHeight * 100}%`
            selection.style.width = `${crop[2] / image.naturalWidth * 100}%`; selection.style.height = `${crop[3] / image.naturalHeight * 100}%`
            selection.setAttribute("aria-description", `${text("media_crop_keys")} ${crop.join(", ")}`)
            draw_image(result, image, mime, draft.read(), 1200); status.textContent = ""
        } catch (error) { status.textContent = `${text("media_preview_error")} ${String(error)}` }
    }
    button("media_zoom_out", () => { zoom = Math.max(1, zoom / 1.5); paint() })
    button("media_zoom_in", () => { zoom = Math.min(8, zoom * 1.5); paint() })
    button("media_fit", () => { zoom = 1; paint() })
    button("media_rotate", () => draft.update({ image_rotation: String((Number(draft.read().image_rotation || 0) + 90) % 360) }))
    button("media_crop_all", () => draft.update({ image_crop: "" }))
    const adjust = (crop: number[], dx: number, dy: number, resize: boolean): string => {
        const [x, y, width, height] = crop, w = image.naturalWidth, h = image.naturalHeight
        return (resize ? [x, y, Math.max(1, Math.min(w - x, width + dx)), Math.max(1, Math.min(h - y, height + dy))]
            : [Math.max(0, Math.min(w - width, x + dx)), Math.max(0, Math.min(h - height, y + dy)), width, height]).map(Math.round).join(",")
    }
    selection.addEventListener("keydown", event => {
        const delta: Record<string, number[]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }, step = event.shiftKey ? 10 : 1
        if (!delta[event.key] || !ready) return
        event.preventDefault(); event.stopPropagation()
        try { draft.update({ image_crop: adjust(image_crop(image.naturalWidth, image.naturalHeight, draft.read().image_crop), delta[event.key][0] * step, delta[event.key][1] * step, event.target === handle) }) }
        catch (error) { status.textContent = `${text("media_preview_error")} ${String(error)}` }
    }, { signal })
    selection.addEventListener("pointerdown", event => {
        if (!ready || event.button !== 0) return
        let crop: number[]
        try { crop = image_crop(image.naturalWidth, image.naturalHeight, draft.read().image_crop) }
        catch { return } // Invalid fields remain editable; paint reports their validation error.
        event.preventDefault(); event.stopPropagation(); selection.focus(); selection.setPointerCapture(event.pointerId)
        const bounds = stage.getBoundingClientRect(), x = event.clientX, y = event.clientY, resize = event.target === handle
        const move = (next: PointerEvent): void => { if (next.pointerId === event.pointerId) draft.update({ image_crop: adjust(crop, (next.clientX - x) / bounds.width * image.naturalWidth, (next.clientY - y) / bounds.height * image.naturalHeight, resize) }, false) }
        const end = (next: PointerEvent): void => {
            if (next.pointerId !== event.pointerId) return
            selection.removeEventListener("pointermove", move); selection.removeEventListener("pointerup", end); selection.removeEventListener("pointercancel", cancel)
            if (selection.hasPointerCapture(event.pointerId)) selection.releasePointerCapture(event.pointerId)
            draft.update({})
        }
        const cancel = (next: PointerEvent): void => { draft.update({ image_crop: crop.join(",") }, false); end(next) }
        selection.addEventListener("pointermove", move, { signal }); selection.addEventListener("pointerup", end, { signal }); selection.addEventListener("pointercancel", cancel, { signal })
    }, { signal })
    draft.subscribe(paint)
    signal.addEventListener("abort", () => { ready = false; image.src = ""; URL.revokeObjectURL(url); source.width = source.height = result.width = result.height = 0 }, { once: true })
    image.src = url
    void image.decode().then(() => {
        signal.throwIfAborted()
        if (image.naturalWidth * image.naturalHeight > 40_000_000) throw new Error("Image exceeds 40 megapixels")
        const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
        source.width = Math.max(1, Math.round(image.naturalWidth * scale)); source.height = Math.max(1, Math.round(image.naturalHeight * scale))
        const context = source.getContext("2d"); if (!context) throw new Error("Canvas is unavailable")
        context.drawImage(image, 0, 0, source.width, source.height); ready = true; root.dataset.ready = "true"; paint()
    }).catch(error => { if (!signal.aborted) status.textContent = `${text("media_preview_error")} ${String(error)}` })
    stage.append(source, selection); viewport.append(stage)
    const source_label = document.createElement("h4"), result_label = document.createElement("h4")
    source_label.textContent = text("media_source"); result_label.textContent = text("media_live_preview")
    root.append(tools, source_label, viewport, result_label, result, status); return root
}
