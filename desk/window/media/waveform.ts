/** Bounded, local waveform analysis and source playback; range controls share the FFmpeg trim draft. */
import { text, type desk_window } from "../../index.ts"
import { window_audio_enabled, window_volume } from "../../action/volume.ts"
import type { Media_Draft } from "./editor.ts"
const waveforms = new WeakMap<Blob, Float32Array>()

export function waveform_editor(item: desk_window, file: Blob, draft: Media_Draft, signal: AbortSignal): HTMLElement {
    const root = document.createElement("section"), tools = document.createElement("div"), canvas = document.createElement("canvas"), status = document.createElement("p"), player = document.createElement("audio")
    root.className = "desk_waveform_editor"; tools.className = "desk_media_tools"; canvas.width = 1200; canvas.height = 160
    canvas.setAttribute("aria-label", text("media_waveform")); status.setAttribute("role", "status"); status.textContent = text("media_loading")
    player.controls = true; player.preload = "metadata"; player.setAttribute("aria-label", text("media_source_audio"))
    player.muted = !window_audio_enabled(item); player.volume = window_volume(item)
    const url = URL.createObjectURL(file); player.src = url
    const start = document.createElement("input"), end = document.createElement("input"), range = document.createElement("output")
    for (const [input, key] of [[start, "media_selection_start"], [end, "media_selection_end"]] as const) {
        input.type = "range"; input.min = "0"; input.max = "0"; input.step = "0.01"; input.disabled = true; input.setAttribute("aria-label", text(key))
        const label = document.createElement("label"); label.append(text(key), input); root.append(label)
    }
    let peaks: Float32Array | null = null, duration = 0, zoom = 1, offset = 0, loading = false
    const button = (key: string, action: () => void): void => {
        const node = document.createElement("button"); node.type = "button"; node.textContent = text(key); node.addEventListener("click", action, { signal }); tools.append(node)
    }
    const selection = (): [number, number] => {
        const options = draft.read(), from = Math.min(duration, Math.max(0, Number(options.media_start || 0))), length = Number(options.media_duration || 0)
        return [from, length ? Math.min(duration, from + Math.max(0, length)) : duration]
    }
    const paint = (): void => {
        if (!duration || signal.aborted) return
        const [from, to] = selection(), span = duration / zoom
        start.max = end.max = String(duration); start.value = String(from); end.value = String(to)
        range.textContent = `${from.toFixed(2)} – ${to.toFixed(2)} s`
        const context = canvas.getContext("2d"); if (!context) return
        context.clearRect(0, 0, canvas.width, canvas.height)
        const x = (time: number): number => (time - offset) / span * canvas.width
        context.fillStyle = getComputedStyle(root).color; context.globalAlpha = .15
        context.fillRect(x(from), 0, x(to) - x(from), canvas.height); context.globalAlpha = .8
        if (peaks) for (let i = 0; i < canvas.width; i++) {
            const index = Math.min(peaks.length - 1, Math.floor((offset + i / canvas.width * span) / duration * peaks.length)), height = Math.max(1, peaks[index] * 140)
            context.fillRect(i, (canvas.height - height) / 2, 1, height)
        }
        context.globalAlpha = 1; context.fillRect(x(player.currentTime), 0, 2, canvas.height)
        root.dataset.selection = `${from},${to}`
    }
    const update = (from: number, to: number, commit = true): void => {
        const a = Math.max(0, Math.min(from, to, duration - .01)), b = Math.min(duration, Math.max(from, to, a + .01))
        draft.update({ media_start: a.toFixed(2), media_duration: (b - a).toFixed(2) }, commit)
    }
    for (const input of [start, end]) {
        input.addEventListener("input", () => { const [a, b] = selection(); update(input === start ? Number(start.value) : a, input === end ? Number(end.value) : b, false) }, { signal })
        input.addEventListener("change", () => draft.update({}), { signal })
    }
    button("media_zoom_out", () => { zoom = Math.max(1, zoom / 2); offset = Math.min(offset, duration - duration / zoom); paint() })
    button("media_zoom_in", () => { zoom = Math.min(32, zoom * 2); offset = Math.max(0, Math.min(duration - duration / zoom, player.currentTime - duration / zoom / 2)); paint() })
    button("media_fit", () => { zoom = 1; offset = 0; paint() })
    button("media_select_all", () => draft.update({ media_start: "0", media_duration: "0" }))
    canvas.addEventListener("pointerdown", event => {
        if (!duration || event.button !== 0) return
        event.preventDefault(); event.stopPropagation(); canvas.setPointerCapture(event.pointerId)
        const bounds = canvas.getBoundingClientRect(), time = (x: number): number => offset + Math.max(0, Math.min(1, (x - bounds.left) / bounds.width)) * duration / zoom, from = time(event.clientX), initial = draft.read()
        let moved = false
        player.currentTime = from
        const move = (next: PointerEvent): void => { if (next.pointerId === event.pointerId) { moved = true; update(from, time(next.clientX), false) } }
        const finish = (next: PointerEvent): void => {
            if (next.pointerId !== event.pointerId) return
            canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", finish); canvas.removeEventListener("pointercancel", cancel)
            if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
            if (moved) draft.update({}); paint()
        }
        const cancel = (next: PointerEvent): void => { draft.update(initial, false); moved = false; finish(next) }
        canvas.addEventListener("pointermove", move, { signal }); canvas.addEventListener("pointerup", finish, { signal }); canvas.addEventListener("pointercancel", cancel, { signal })
    }, { signal })
    const analyze = async (): Promise<void> => {
        if (loading || signal.aborted || !Number.isFinite(player.duration) || player.duration <= 0) return
        loading = true; duration = player.duration; start.disabled = end.disabled = false; paint()
        try {
            // Decode at 16 kHz for visualization only; export keeps the existing encoder's sample-rate policy.
            if (file.size > 16 * 1024 * 1024 || duration > 180) throw new Error(text("media_waveform_limit"))
            const cached = waveforms.get(file)
            if (cached) { peaks = cached; root.dataset.ready = "true"; status.textContent = ""; paint(); return }
            const decoder = new OfflineAudioContext(1, 1, 16000), bytes = await file.arrayBuffer()
            signal.throwIfAborted()
            const audio = await decoder.decodeAudioData(bytes); signal.throwIfAborted()
            if (audio.numberOfChannels > 8 || audio.length * audio.numberOfChannels > 24_000_000) throw new Error(text("media_waveform_limit"))
            const bins = 12000, output = new Float32Array(bins)
            for (let channel = 0; channel < audio.numberOfChannels; channel++) {
                const samples = audio.getChannelData(channel)
                for (let i = 0; i < samples.length; i++) { const bin = Math.min(bins - 1, Math.floor(i / samples.length * bins)); output[bin] = Math.max(output[bin], Math.abs(samples[i])) }
            }
            waveforms.set(file, output); peaks = output; root.dataset.ready = "true"; status.textContent = ""; paint()
        } catch (error) { if (!signal.aborted) status.textContent = `${text("media_waveform_unavailable")} ${String(error)}` }
    }
    player.addEventListener("loadedmetadata", () => void analyze(), { signal }); player.addEventListener("timeupdate", paint, { signal })
    player.addEventListener("error", () => { status.textContent = text("media_waveform_unavailable") }, { signal })
    draft.subscribe(paint)
    signal.addEventListener("abort", () => { peaks = null; player.pause(); player.removeAttribute("src"); player.load(); URL.revokeObjectURL(url); canvas.width = canvas.height = 0 }, { once: true })
    const heading = document.createElement("h4"); heading.textContent = text("media_source_audio")
    root.prepend(heading, player, tools, canvas); root.append(range, status); return root
}
