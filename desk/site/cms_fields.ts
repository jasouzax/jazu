/* Readable names, help and input types for content attributes, and the manager's own confirmation. */
const table: Record<string, [string, string, string?, string?]> = {
    name: ["Title", "タイトル"], id: ["ID", "ID", "Short unique name used in the address", "アドレスに使う短い一意の名前"],
    path: ["Page address", "ページのアドレス", "Starts with /, for example /about", "/で始めます（例：/about）"],
    lang: ["Language", "言語"], date: ["Date", "日付"], info: ["Summary", "概要"], description: ["Description", "説明"],
    image: ["Image", "画像"], cover: ["Cover image", "カバー画像"], photo: ["Photo", "写真"], media: ["Media", "メディア"],
    poster: ["Poster image", "ポスター画像"], profile: ["Profile image", "プロフィール画像"], audio: ["Audio", "音声"], src: ["File", "ファイル"],
}
export const field_text = (key: string, ja: boolean): { label: string, help: string } => {
    const row = Object.hasOwn(table, key) ? table[key] : undefined, words = key.replace(/[_-]+/g, " ")
    return { label: row?.[ja ? 1 : 0] ?? words.charAt(0).toUpperCase() + words.slice(1), help: row?.[ja ? 3 : 2] ?? "" }
}
const tags: Record<string, [string, string]> = {
    page: ["Page", "ページ"], project: ["Project", "プロジェクト"], event: ["Event", "イベント"], note: ["Note", "ノート"], window: ["Window", "ウィンドウ"],
}
/** A readable element name; names that are not listed keep their spelling, with a capital. */
export const tag_text = (tag: string, ja: boolean): string => tags[tag]?.[ja ? 1 : 0] ?? tag.charAt(0).toUpperCase() + tag.slice(1).replace(/[_-]+/g, " ")

/** Marks empty required fields, reveals the first one and returns whether all are filled. */
export function check_required(view: HTMLElement, message: string): boolean {
    let first: HTMLInputElement | undefined
    for (const input of view.querySelectorAll<HTMLInputElement>("[required]")) {
        const empty = !input.value.trim(), error = input.closest("label")!.querySelector(".cms_error")!
        input.setAttribute("aria-invalid", String(empty)); error.textContent = empty ? message : ""
        if (empty) first ??= input
    }
    for (let box = first?.closest("details"); box; box = box.parentElement?.closest("details")) box.open = true
    first?.focus()
    return !first
}
export function confirm_box(message: string, ok: string, cancel: string): Promise<boolean> {
    return new Promise(resolve => {
        const dialog = document.createElement("dialog"), text = document.createElement("p"), actions = document.createElement("div")
        dialog.className = "cms_confirm"; actions.className = "cms_actions"; text.textContent = message
        const done = (value: boolean) => { dialog.close(); dialog.remove(); resolve(value) }
        for (const [label, value] of [[cancel, false], [ok, true]] as const) {
            const button = document.createElement("button"); button.type = "button"; button.textContent = label
            button.addEventListener("click", () => done(value)); actions.append(button)
        }
        dialog.addEventListener("cancel", event => { event.preventDefault(); done(false) })
        dialog.addEventListener("keydown", event => event.stopPropagation())
        dialog.append(text, actions); document.body.append(dialog); dialog.showModal()
    })
}
