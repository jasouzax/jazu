/** Native page operations preserve text/vectors; explicit image exports rasterize through the viewer's local PDF.js loader. */
import type { Converter, Options } from "./graph.ts"
import { pdf_route, pdf_image_routes } from "../../shared/conversions.ts"
import type { RenderTask } from "pdfjs-dist"
import { site_url } from "../site/root.ts"
type Library = typeof import("pdf-lib")
let library: Promise<Library> | undefined
export function load_pdf_tools(): Promise<Library> {
    return library ??= fetch(site_url("/assets/pdf-tools.json")).then(async response => {
        if (!response.ok) throw new Error("PDF tools unavailable")
        const assets = await response.json()
        return import(/* @vite-ignore */ site_url(assets.module)) as Promise<Library>
    }).catch(error => { library = undefined; throw error })
}
export function page_indices(value: string, count: number): number[] {
    if (!value.trim()) return Array.from({ length: count }, (_, i) => i)
    const result: number[] = []
    for (const part of value.split(",")) {
        const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part)
        if (!match) throw new Error("Use page numbers or ranges, for example 1,3-5,2")
        const start = Number(match[1]), end = Number(match[2] ?? match[1]), step = start <= end ? 1 : -1
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < 1 || start > count || end > count) throw new Error(`Pages must be between 1 and ${count}`)
        if (result.length + Math.abs(end - start) + 1 > 10000) throw new Error("Output exceeds 10000 pages")
        for (let n = start; ; n += step) { result.push(n - 1); if (n === end) break }
    }
    return result
}
export async function merge_pdfs(files: Blob[], signal: AbortSignal): Promise<Blob> {
    const { PDFDocument } = await load_pdf_tools(), output = await PDFDocument.create()
    let count = 0
    for (const file of files) {
        signal.throwIfAborted()
        const source = await PDFDocument.load(await file.arrayBuffer())
        count += source.getPageCount()
        if (count > 10000) throw new Error("Merged PDF exceeds 10000 pages")
        for (const page of await output.copyPages(source, source.getPageIndices())) output.addPage(page)
    }
    signal.throwIfAborted()
    return new Blob([new Uint8Array(await output.save())], { type: "application/pdf" })
}
export async function transform_pdf(file: Blob, options: Options, signal: AbortSignal, tools?: Library): Promise<Blob> {
    signal.throwIfAborted()
    const { PDFDocument, degrees } = tools ?? await load_pdf_tools()
    const source = await PDFDocument.load(await file.arrayBuffer())
    signal.throwIfAborted()
    const indices = page_indices(options.pdf_pages ?? "", source.getPageCount()), output = await PDFDocument.create()
    if (!indices.length) throw new Error("PDF has no pages")
    const rotation = Number(options.pdf_rotation || 0)
    if (!Number.isFinite(rotation) || !Number.isInteger(rotation / 90)) throw new Error("PDF rotation must be a multiple of 90 degrees")
    const rotate = new Set(page_indices(options.pdf_rotate_pages ?? "", source.getPageCount()))
    const copied = await output.copyPages(source, indices)
    for (const [index, page] of copied.entries()) {
        if (rotate.has(indices[index])) page.setRotation(degrees(((page.getRotation().angle + rotation) % 360 + 360) % 360))
        output.addPage(page)
    }
    signal.throwIfAborted()
    const bytes = await output.save()
    signal.throwIfAborted()
    return new Blob([new Uint8Array(bytes)], { type: "application/pdf" })
}
export const pdf_converter: Converter = {
    ...pdf_route,
    fields: [{ key: "pdf_pages", label: "Pages in output order (blank = all; e.g. 3,1-2)", value: "" },
        { key: "pdf_rotation", label: "Rotation (clockwise degrees)", value: "0", type: "number", step: "90" },
        { key: "pdf_rotate_pages", label: "Source pages to rotate (blank = all)", value: "" }],
    run: transform_pdf,
}

export async function raster_pdf(file: Blob, mime: string, options: Options, signal: AbortSignal, single = false): Promise<Blob[]> {
    signal.throwIfAborted()
    const dpi = Number(options.pdf_dpi || 144), quality = Number(options.image_quality || .85)
    if (!Number.isFinite(dpi) || dpi < 36 || dpi > 600 || !Number.isFinite(quality) || quality < 0 || quality > 1) throw new Error("Invalid PDF resolution or image quality")
    const { load_pdf } = await import("../window/media/pdf.ts"), { pdf, assets } = await load_pdf()
    signal.throwIfAborted()
    const loading = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false,
        cMapUrl: assets.base + "cmaps/", cMapPacked: true, standardFontDataUrl: assets.base + "standard_fonts/", wasmUrl: assets.base + "wasm/" })
    let rendering: RenderTask | null = null
    // Cancellation may terminate an already closing transport; the final destroy below owns cleanup.
    const cancel = () => { rendering?.cancel(); void loading.destroy().catch(() => {}) }
    signal.addEventListener("abort", cancel, { once: true })
    try {
        if (signal.aborted) cancel()
        const document = await loading.promise
        signal.throwIfAborted()
        const indices = page_indices(options.pdf_pages ?? "1", document.numPages)
        if (!indices.length || indices.length > 1000) throw new Error("Choose between 1 and 1000 PDF pages")
        if (single && indices.length !== 1) throw new Error("Select one PDF page, or use a PDF to Image tool folder to export multiple pages")
        const images: Blob[] = []
        let total = 0
        for (const index of indices) {
            signal.throwIfAborted()
            const page = await document.getPage(index + 1), view = page.getViewport({ scale: dpi / 72 })
            const width = Math.ceil(view.width), height = Math.ceil(view.height)
            if (width * height > 40_000_000 || width > 32767 || height > 32767) throw new Error("PDF page exceeds 40 megapixels; reduce the resolution")
            const canvas = globalThis.document.createElement("canvas")
            canvas.width = width; canvas.height = height
            try {
                const context = canvas.getContext("2d")
                if (!context) throw new Error("Canvas is unavailable")
                rendering = page.render({ canvas, canvasContext: context, viewport: view, background: "white" })
                await rendering.promise
                signal.throwIfAborted()
                const image = await new Promise<Blob>((done, fail) => canvas.toBlob(blob => blob ? done(blob) : fail(new Error("Image encoding failed")), mime, quality))
                signal.throwIfAborted()
                if (image.type !== mime) throw new Error(`This browser cannot encode ${mime}`)
                total += image.size
                if (total > 128 * 1024 * 1024) throw new Error("Image output exceeds 128 MiB; select fewer pages or a lower resolution")
                images.push(image)
            } finally { rendering = null; canvas.width = canvas.height = 0; page.cleanup() }
        }
        return images
    } finally { signal.removeEventListener("abort", cancel); await loading.destroy() }
}

export const pdf_image_converters: Converter[] = pdf_image_routes.map(edge => ({
    ...edge,
    fields: [{ key: "pdf_pages", label: "Pages in output order (blank = all; e.g. 3,1-2)", value: "1" },
        { key: "pdf_dpi", label: "Resolution (DPI)", value: "144", type: "number", min: "36", max: "600", step: "1" },
        ...(edge.to === "image/png" ? [] : [{ key: "image_quality", label: "JPEG/WebP quality (0–1)", value: "0.85", type: "number" as const, min: "0", max: "1", step: "0.01" }])],
    run: async (file, options, signal) => (await raster_pdf(file, edge.to, options, signal, true))[0],
    run_many: (file, options, signal) => raster_pdf(file, edge.to, options, signal),
}))
