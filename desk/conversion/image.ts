/** Local canvas encoders. Reject unsupported encoders rather than mislabelling PNG bytes. */
import type { Converter, Field, Options } from "./graph.ts"
import { image_routes } from "../../shared/conversions.ts"
export { image_sources } from "../../shared/conversions.ts"
export const image_fields: Field[] = [
    { key: "image_width", label: "Width (0 = automatic)", value: "0", type: "number", min: "0", max: "32767" },
    { key: "image_height", label: "Height (0 = automatic)", value: "0", type: "number", min: "0", max: "32767" },
    { key: "image_rotation", label: "Rotation (clockwise degrees)", value: "0", type: "number", step: "90" },
    { key: "image_quality", label: "JPEG/WebP quality (0–1)", value: "0.92", type: "number", min: "0", max: "1", step: "0.01" },
    { key: "image_background", label: "Background (CSS color, blank = transparent)", value: "" },
    { key: "image_crop", label: "Crop (x,y,width,height; blank = all)", value: "" },
    { key: "image_flip", label: "Flip (horizontal or vertical, blank = none)", value: "" },
    { key: "image_brightness", label: "Brightness (0–200%)", value: "100", type: "number", min: "0", max: "200" },
    { key: "image_saturation", label: "Saturation (0–200%)", value: "100", type: "number", min: "0", max: "200" },
]
export function image_dimensions(width: number, height: number, options: Options): { width: number, height: number, rotation: number, quality: number } {
    let w = Number(options.image_width || 0), h = Number(options.image_height || 0)
    const rotation = Number(options.image_rotation || 0), quality = Number(options.image_quality || .92)
    if (![w, h].every(value => Number.isInteger(value) && value >= 0) || !Number.isInteger(rotation / 90) || !Number.isFinite(quality) || quality < 0 || quality > 1) throw new Error("Invalid image dimensions, rotation or quality")
    if (!w && !h) { w = width; h = height }
    else if (!w) w = Math.max(1, Math.round(width * h / height))
    else if (!h) h = Math.max(1, Math.round(height * w / width))
    if (w > 32767 || h > 32767 || w * h > 40_000_000) throw new Error("Image exceeds 40 megapixels or maximum dimensions")
    return { width: w, height: h, rotation: ((rotation % 360) + 360) % 360, quality }
}
export function image_crop(width: number, height: number, value = ""): number[] {
    if (!value) return [0, 0, width, height]
    if (!/^\d+,\d+,\d+,\d+$/.test(value)) throw new Error("Crop must be x,y,width,height")
    const crop = value.split(",").map(Number)
    if (!crop[2] || !crop[3] || crop[0] + crop[2] > width || crop[1] + crop[3] > height) throw new Error("Crop exceeds image bounds")
    return crop
}
/** Shared transform for export and live preview. Preview scale limits canvas allocation only. */
export function draw_image(canvas: HTMLCanvasElement, image: HTMLImageElement, mime: string, options: Options, limit = Infinity): number {
    const crop = image_crop(image.naturalWidth, image.naturalHeight, options.image_crop)
    const size = image_dimensions(crop[2], crop[3], options), swap = size.rotation === 90 || size.rotation === 270
    const scale = Math.min(1, limit / Math.max(size.width, size.height))
    canvas.width = Math.max(1, Math.round((swap ? size.height : size.width) * scale))
    canvas.height = Math.max(1, Math.round((swap ? size.width : size.height) * scale))
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Canvas is unavailable")
    const background = options.image_background || (mime === "image/jpeg" ? "white" : "")
    if (background) {
        if (!CSS.supports("color", background)) throw new Error("Invalid background color")
        context.fillStyle = background; context.fillRect(0, 0, canvas.width, canvas.height)
    }
    context.translate(canvas.width / 2, canvas.height / 2); context.rotate(size.rotation * Math.PI / 180)
    if (options.image_flip && !["horizontal", "vertical"].includes(options.image_flip)) throw new Error("Invalid flip")
    context.scale((options.image_flip === "horizontal" ? -1 : 1) * scale, (options.image_flip === "vertical" ? -1 : 1) * scale)
    const brightness = Number(options.image_brightness ?? 100), saturation = Number(options.image_saturation ?? 100)
    if (![brightness, saturation].every(n => Number.isFinite(n) && n >= 0 && n <= 200)) throw new Error("Invalid color adjustment")
    context.filter = `brightness(${brightness}%) saturate(${saturation}%)`
    context.drawImage(image, crop[0], crop[1], crop[2], crop[3], -size.width / 2, -size.height / 2, size.width, size.height)
    return size.quality
}
export async function encode_image(file: Blob, mime: string, options: Options, signal: AbortSignal, alternatives: readonly string[] = []): Promise<Blob> {
    signal.throwIfAborted()
    const url = URL.createObjectURL(file), image = new Image(), canvas = document.createElement("canvas")
    try {
        image.src = url; await image.decode(); signal.throwIfAborted()
        const quality = draw_image(canvas, image, mime, options)
        let smallest: Blob | null = null
        for (const format of new Set([mime, ...alternatives])) {
            signal.throwIfAborted()
            const output = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Image encoding failed")), format, quality))
            signal.throwIfAborted()
            if (output.type !== format) throw new Error(`This browser cannot encode ${format}`)
            if (!smallest || output.size < smallest.size) smallest = output
        }
        return smallest!
    } finally { canvas.width = canvas.height = 0; image.src = ""; URL.revokeObjectURL(url) }
}
export const image_converters: Converter[] = image_routes.map(edge => ({
    ...edge, fields: image_fields.filter(field => edge.to !== "image/png" || field.key !== "image_quality"),
    run: (file, options, signal) => encode_image(file, edge.to, options, signal),
}))
