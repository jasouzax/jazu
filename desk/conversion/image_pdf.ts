/** Image PDFs use the existing lazy PDF library and canvas encoder, without starting a shell.
 * One image per page; names determine batch order and only one decoded image is held at a time.
 */
import { encode_image, image_fields } from "./image.ts"
import { load_pdf_tools } from "./pdf.ts"
import type { Field, Options } from "./graph.ts"

export const image_pdf_fields: Field[] = [
    ...image_fields.map(field => field.key === "image_quality" ? { ...field, value: "0.82" } : field),
    { key: "pdf_image_compression", label: "Image compression", value: "auto", choices: [{ value: "auto", label: "Automatic (smaller image)" }, { value: "jpeg", label: "JPEG (adjustable quality)" }, { value: "png", label: "PNG (lossless)" }] },
    { key: "pdf_paper", label: "Paper size", value: "image", choices: [{ value: "image", label: "Fit image" }, { value: "a4", label: "A4" }, { value: "letter", label: "US Letter" }] },
    { key: "pdf_margin", label: "Page margin (mm)", value: "0", type: "number", min: "0", max: "100", step: "1" },
]

export function image_pdf_page(width: number, height: number, options: Options): { width: number, height: number, x: number, y: number, image_width: number, image_height: number } {
    const paper = options.pdf_paper || "image", margin = Number(options.pdf_margin || 0) * 72 / 25.4
    if (!["image", "a4", "letter"].includes(paper) || !Number.isFinite(margin) || margin < 0 || margin > 100 * 72 / 25.4) throw new Error("Invalid PDF paper size or margin")
    // At image size, use 96 pixels/inch; fixed paper fits proportionally inside the margins.
    const [w, h] = paper === "a4" ? [595.28, 841.89] : paper === "letter" ? [612, 792] : [width * .75 + 2 * margin, height * .75 + 2 * margin]
    if (w <= 2 * margin || h <= 2 * margin) throw new Error("Margins leave no room for the image")
    const scale = Math.min((w - 2 * margin) / width, (h - 2 * margin) / height)
    return { width: w, height: h, x: (w - width * scale) / 2, y: (h - height * scale) / 2, image_width: width * scale, image_height: height * scale }
}

export async function convert_images(files: { file: Blob, name: string }[], options: Options, signal: AbortSignal): Promise<Blob> {
    signal.throwIfAborted()
    if (!files.length || files.length > 1000) throw new Error("Choose between 1 and 1000 images")
    const compression = options.pdf_image_compression || "auto"
    if (!["auto", "jpeg", "png"].includes(compression)) throw new Error("Invalid image compression")
    const { PDFDocument } = await load_pdf_tools(), pdf = await PDFDocument.create()
    const ordered = [...files].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }) || a.name.localeCompare(b.name, "en"))
    for (const { file } of ordered) {
        signal.throwIfAborted()
        const encoded = await encode_image(file, compression === "png" ? "image/png" : "image/jpeg", { ...options, image_quality: options.image_quality || "0.82" }, signal, compression === "auto" ? ["image/png"] : [])
        const image = encoded.type === "image/png" ? await pdf.embedPng(await encoded.arrayBuffer()) : await pdf.embedJpg(await encoded.arrayBuffer())
        const page = image_pdf_page(image.width, image.height, options)
        pdf.addPage([page.width, page.height]).drawImage(image, { x: page.x, y: page.y, width: page.image_width, height: page.image_height })
    }
    signal.throwIfAborted()
    const bytes = await pdf.save()
    signal.throwIfAborted()
    return new Blob([new Uint8Array(bytes)], { type: "application/pdf" })
}

export function convert_image(file: Blob, signal: AbortSignal, options: Options = {}): Promise<Blob> {
    return convert_images([{ file, name: "image" }], options, signal)
}
