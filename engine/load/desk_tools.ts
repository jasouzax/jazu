/** Search-facing data for generated /desk tool pages. */

// TEMPORARY-CHECKPOINT (EQI): generated tool pages are noindex until listed here.
// Reason: the other generated pages are not shown to work, or duplicate another page.
// Remove when every generated page is verified or no longer generated. List a slug only after its page
// has converted a real file in a browser. Tracked: COMPONENTS.md "Tool routes"; AGENTS.md "Notes & tips".
const verified: Record<string, string> = {
    png: "jpeg pdf webp",
    jpeg: "pdf png webp",
    webp: "jpeg pdf png",
    bmp: "jpeg pdf png webp",
    avif: "jpeg pdf png webp",
    svg: "jpeg pdf png webp",
    ico: "jpeg pdf png webp",
    csv: "json",
    tsv: "json",
    json: "csv tsv",
    mp4: "flac gif m4a mkv mov mp3 ogg wav webm",
    webm: "flac gif m4a mkv mov mp3 mp4 ogg wav",
    mov: "flac gif m4a mkv mp3 mp4 ogg wav webm",
    mkv: "flac gif m4a mov mp3 mp4 ogg wav webm",
    mp3: "flac m4a ogg wav",
    wav: "flac m4a mp3 ogg",
    ogg: "flac m4a mp3 wav",
    flac: "m4a mp3 ogg wav",
    m4a: "flac mp3 ogg wav",
    gif: "jpeg mkv mov mp4 pdf png webm webp",
}
export const verified_tools: ReadonlySet<string> = new Set(Object.entries(verified).flatMap(([from, targets]) => targets.split(" ").map(to => `${from}-to-${to}`)))

const extensions: Record<string, string> = { jpeg: ".jpeg,.jpg" }

/** Browsers disagree on some MIME names (mkv, ico, m4a), so the extension is accepted too. */
export const tool_accept = (format: string, mime: string): string => `${mime},${extensions[format] ?? `.${format}`}`

type kind = "image" | "pdf" | "table" | "video" | "audio" | "gif"
function kind_of(format: string): kind {
    if (["png", "jpeg", "jpg", "webp", "bmp", "avif", "svg", "ico"].includes(format)) return "image"
    if (format === "pdf") return "pdf"
    if (["csv", "tsv", "json"].includes(format)) return "table"
    if (format === "gif") return "gif"
    return ["mp3", "wav", "ogg", "flac", "m4a"].includes(format) ? "audio" : "video"
}

const nouns: Record<string, Record<kind, string>> = {
    en: { image: "image", pdf: "document", table: "data", video: "video", audio: "audio", gif: "animation" },
    ja: { image: "画像", pdf: "文書", table: "データ", video: "動画", audio: "音声", gif: "アニメーション" },
}

/** A distinct name and description for a conversion page; null for other tools and languages. */
export function tool_text(lang: string, slug: string): { name: string, info: string } | null {
    const match = /^([a-z0-9]+)-to-([a-z0-9]+)$/.exec(slug), noun = nouns[lang]
    if (!match || !noun) return null
    const [, from, to] = match, a = from.toUpperCase(), b = to.toUpperCase()
    const source = noun[kind_of(from)], target = noun[kind_of(to)]
    const sound = kind_of(from) === "video" && kind_of(to) === "audio", silent = kind_of(from) === "video" && to === "gif"
    if (lang === "ja") return {
        name: `${a}から${b}へ変換`,
        info: `${a}${source}を${b}${target}に変換します。${sound ? "音声トラックだけを取り出します。" : silent ? "GIFに音声は含まれません。" : ""}変換はお使いのブラウザ内で行われます。ファイルを追加し、結果をダウンロードしてください。`,
    }
    return {
        name: `${a} to ${b}`,
        info: `Convert ${a} ${source} to ${b} ${target} in your browser.${sound ? " Only the sound track is kept." : silent ? " The GIF has no sound." : ""} Add a file and download the result; the conversion runs on your device.`,
    }
}
