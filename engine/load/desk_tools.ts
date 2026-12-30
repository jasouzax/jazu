/** Search-facing data for generated /desk tool pages. */

const extensions: Record<string, string> = { jpeg: ".jpeg,.jpg" }

// PDF compress stays out: the converter only saves the document again.
const specific_tools: Record<string, Record<string, { name: string, info: string }>> = {
    en: {
        "image-to-pdf": { name: "Image to PDF", info: "Combine images into one PDF in natural filename order, one image per page. Adjust quality, dimensions, paper size and margins locally in your browser." },
        "image-editor": { name: "Image Editor", info: "Crop, resize, rotate, flip and adjust colors with a live preview in your browser. Undo edits, keep the original and export PNG, JPEG or WebP." },
        "audio-editor": { name: "Audio Editor", info: "Trim audio with a waveform, adjust volume and fades, undo edits and export locally. Waveform previews support files up to 180 seconds and 16 MiB." },
        "video-trimmer": { name: "Video Trimmer", info: "Trim video in your browser. Set the start and duration, preview the exported clip, adjust compression and audio settings, then download locally." },
        "pdf-merge": { name: "Merge PDF", info: "Combine two PDF files into one in your browser. Add the first file to the first window and the second file to the next, then download the merged PDF." },
        "pdf-split": { name: "Split PDF", info: "Split a PDF in your browser. Use Options to extract a page range or split into individual pages (up to 32), then preview and download the results." },
        "pdf-rotate": { name: "Rotate PDF", info: "Rotate PDF pages in your browser. Add a file to get every page turned 90 degrees clockwise; change the angle or pick pages under Options in the side panel." },
    },
    ja: {
        "image-to-pdf": { name: "画像をPDFに変換", info: "画像をファイル名の自然順で並べ、1枚につき1ページのPDFにまとめます。画質、画像サイズ、用紙サイズ、余白をブラウザ内で調整できます。" },
        "image-editor": { name: "画像の編集", info: "画像をブラウザ内で切り抜き、サイズ変更、回転、反転、色調整できます。編集前後をプレビューし、元画像を保持したまま、元に戻す・やり直しを使ってPNG・JPEG・WebPで書き出せます。" },
        "audio-editor": { name: "音声の編集", info: "波形を確認しながら音声をトリミングし、音量やフェードを調整してブラウザ内で書き出せます。元に戻す・やり直しに対応し、波形プレビューは180秒・16 MiBまで利用できます。" },
        "video-trimmer": { name: "動画のトリミング", info: "動画の開始位置と長さを指定して、ブラウザ内でトリミングできます。元のファイルを保持したまま、圧縮や音声の設定を調整し、書き出したクリップをプレビューしてダウンロードできます。" },
        "pdf-merge": { name: "PDFを結合", info: "2つのPDFファイルをブラウザ内で1つにまとめます。最初のウィンドウに1つ目、次のウィンドウに2つ目のファイルを追加し、結合したPDFをダウンロードしてください。" },
        "pdf-split": { name: "PDFを分割", info: "PDFをブラウザ内で分割します。ファイルを追加して結果のウィンドウを選び、サイドパネルのオプションで「Split into individual pages」（32ページまで）を選ぶか、ページ範囲を入力してください。" },
        "pdf-rotate": { name: "PDFを回転", info: "PDFのページをブラウザ内で回転します。ファイルを追加すると全ページが時計回りに90度回転します。角度や対象ページはサイドパネルのオプションで変更できます。" },
    },
}

/** Browsers disagree on some MIME names (mkv, ico, m4a), so the extension is accepted too. */
export const tool_accept = (format: string, mime: string): string => `${mime},${extensions[format] ?? `.${format}`}`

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
    pdf: "jpeg png webp",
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
export const verified_tools: ReadonlySet<string> = new Set(Object.entries(verified).flatMap(([from, targets]) => targets.split(" ").map(to => `${from}-to-${to}`)).concat(Object.keys(specific_tools.en)))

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

/** Distinct localized descriptions for verified workflows and supported conversion/operation families. */
export function tool_text(lang: string, slug: string): { name: string, info: string } | null {
    if (specific_tools[lang]?.[slug]) return specific_tools[lang][slug]
    const operation = /^(image|video|audio)-(compress|resize|crop|rotate|flip|editor|trimmer)$/.exec(slug)
    if (operation && nouns[lang]) {
        const source = nouns[lang][operation[1] as kind], action = operation[2]
        const english: Record<string, string> = { compress: "Compress", resize: "Resize", crop: "Crop", rotate: "Rotate", flip: "Flip", editor: "Editor", trimmer: "Trimmer" }
        const japanese: Record<string, string> = { compress: "圧縮", resize: "サイズ変更", crop: "切り抜き", rotate: "回転", flip: "反転", editor: "編集", trimmer: "トリミング" }
        if (lang === "ja") return { name: `${source}の${japanese[action]}`, info: `${source}の${japanese[action]}をブラウザ内で行います。ファイルを追加し、オプションで設定を調整して、プレビューとダウンロードができます。` }
        const name = source[0].toUpperCase() + source.slice(1)
        return { name: ["editor", "trimmer"].includes(action) ? `${name} ${english[action]}` : `${english[action]} ${name}`, info: `Use local ${source} ${action} tools in your browser. Add a file, adjust processing settings under Options, preview and download the result.` }
    }
    if (slug === "pdf-compress") return lang === "ja" ? { name: "PDFを最適化", info: "ブラウザ内でPDFを再保存します。画像の再圧縮は行わず、ファイルが小さくなるとは限りません。元のファイルと比較してダウンロードできます。" } : { name: "Optimize PDF", info: "Resave a PDF using object streams locally in your browser. Embedded images are not recompressed, and a smaller file is not guaranteed. Compare before downloading." }
    const match = /^([a-z0-9]+)-to-([a-z0-9]+)$/.exec(slug), noun = nouns[lang]
    if (!match || !noun) return null
    const [, from, to] = match, a = from.toUpperCase(), b = to.toUpperCase()
    const source = noun[kind_of(from)], target = noun[kind_of(to)]
    if (from === "pdf" && kind_of(to) === "image") return lang === "ja" ? {
        name: `PDFから${b}へ変換`, info: `PDFの各ページを${b}画像としてブラウザ内で書き出します。ページ範囲、解像度、対応する画質を選択し、個別またはZIPでダウンロードできます。`,
    } : { name: `PDF to ${b}`, info: `Export PDF pages as ${b} images locally in your browser. Select pages, resolution and applicable quality, then download each image or a ZIP archive.` }
    if (to === "pdf" && ["image", "gif"].includes(kind_of(from))) return lang === "ja" ? {
        name: `${a}からPDFへ変換`, info: `${a}画像をファイル名の自然順で並べ、1枚につき1ページのPDFにまとめます。画質、用紙サイズ、余白をブラウザ内で調整し、ダウンロードできます。`,
    } : { name: `${a} to PDF`, info: `Combine ${a} images into one PDF in natural filename order, one image per page. Adjust quality, paper size and margins in your browser, then download.` }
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
