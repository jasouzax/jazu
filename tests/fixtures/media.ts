/** Deterministic, genuinely encoded video fixtures shared by browser conversion and map tests.
 * Canvas encodes a real VP8 keyframe through WebP; MediaBunny supplies explicit WebM timestamps.
 */
import type { Page } from "@playwright/test"
import { Output, BufferTarget, WebMOutputFormat, EncodedVideoPacketSource, EncodedPacket } from "mediabunny"

export async function vp8_webm(page: Page, width = 120, height = 80, frames = 1, frame_duration = 1): Promise<Buffer> {
    const webp = Buffer.from(await page.evaluate(({ width, height }) => {
        const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height
        const context = canvas.getContext("2d")!; context.fillStyle = "blue"; context.fillRect(0, 0, width, height)
        return canvas.toDataURL("image/webp").split(",")[1]
    }, { width, height }), "base64")
    let frame: Uint8Array | undefined
    for (let offset = 12; offset + 8 <= webp.length;) {
        const length = webp.readUInt32LE(offset + 4)
        if (webp.toString("ascii", offset, offset + 4) === "VP8 ") { frame = webp.subarray(offset + 8, offset + 8 + length); break }
        offset += 8 + length + length % 2
    }
    if (!frame) throw new Error("Browser did not encode a VP8 WebP frame")
    const target = new BufferTarget(), output = new Output({ format: new WebMOutputFormat(), target }), source = new EncodedVideoPacketSource("vp8")
    output.addVideoTrack(source); await output.start()
    for (let index = 0; index < frames; index++) await source.add(new EncodedPacket(frame, "key", index * frame_duration, frame_duration), { decoderConfig: { codec: "vp8", codedWidth: width, codedHeight: height } })
    source.close(); await output.finalize()
    if (!target.buffer) throw new Error("WebM fixture has no encoded output")
    return Buffer.from(target.buffer)
}
