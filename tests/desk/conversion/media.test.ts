import { test } from "node:test"
import assert from "node:assert/strict"
import { media_args, media_converters } from "../../../desk/conversion/media.ts"
import { converters } from "../../../desk/conversion/index.ts"
import { route } from "../../../desk/conversion/graph.ts"
import { conversion_catalog } from "../../../shared/conversions.ts"
test("public route catalog matches the executable converter registry", () => {
    assert.deepEqual(converters.map(({ id, from, to, extension }) => ({ id, from, to, extension })), conversion_catalog)
})

test("audio gain and fades apply to real audio/video exports with bounded durations", () => {
    const options = { media_duration: "2", media_gain: "-6", media_fade_in: "0.2", media_fade_out: "0.5" }
    for (const extension of ["wav", "mp3", "mp4", "webm"]) {
        const args = media_args(extension, options), index = args.indexOf("-af")
        assert.ok(index > 0)
        assert.equal(args[index + 1], "volume=-6dB,afade=t=in:st=0:d=0.2,afade=t=out:st=1.5:d=0.5")
    }
    const invalid: Record<string, string>[] = [{ media_gain: "25" }, { media_gain: "NaN" }, { media_fade_in: "-1" }, { media_fade_out: "1" }, { media_duration: "1", media_fade_in: "2" }]
    for (const options of invalid) assert.throws(() => media_args("wav", options))
    for (const converter of media_converters) assert.equal(converter.fields!.some(field => field.key === "media_gain"), converter.extension !== "gif")
    assert.ok(!media_args("gif", options).includes("-af"))
})
test("FFmpeg arguments extract audio and validate trim and video transforms", () => {
    assert.deepEqual(media_args("mp3", { media_start: "2", media_duration: "3" }), ["-abort_on", "empty_output+empty_output_stream", "-ss", "2", "-i", "input", "-t", "3", "-vn", "-b:a", "128k", "-threads", "1", "output.mp3"])
    assert.ok(media_args("mp4", { media_crop: "100:80:0:0", media_rotation: "90", media_flip: "horizontal", media_width: "200" }).includes("crop=100:80:0:0,transpose=1,hflip,scale=200:-2"))
    for (const format of ["mp4", "mov", "mkv"]) assert.ok(media_args(format, {}).includes("pad=ceil(iw/2)*2:ceil(ih/2)*2"))
    assert.ok(media_args("mp4", { media_crop: "99:79:0:0", media_rotation: "90" }).includes("crop=99:79:0:0,transpose=1,pad=ceil(iw/2)*2:ceil(ih/2)*2"))
    for (const format of ["gif", "webm"]) assert.ok(!media_args(format, {}).some(arg => arg.includes("pad=")))
    const invalid: Record<string, string>[] = [{ media_width: "201" }, { media_start: "-1" }, { media_crop: "1:2;movie=x" }, { media_rotation: "45" }, { media_bitrate: "NaN" }]
    for (const options of invalid) assert.throws(() => media_args("mp4", options))
    assert.equal(route(converters, "video/mp4", "audio/mpeg")?.[0].id, "ffmpeg-mp4-mp3")
    assert.equal(route(converters, "audio/mpeg", "video/mp4"), null)
    assert.equal(route(converters, "application/msword", "application/pdf"), null)
})
