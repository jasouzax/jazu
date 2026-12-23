/* Choose a file already on the website instead of typing its path. */
const groups: Record<string, RegExp> = {
    image: /\.(png|jpe?g|gif|webp|avif|svg)$/i,
    audio: /\.(mp3|wav|ogg|m4a|flac)$/i,
    media: /\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mp3|wav|ogg|m4a|flac)$/i,
}
const kind_of: Record<string, string> = { image: "image", cover: "image", photo: "image", profile: "image", poster: "image", audio: "audio", media: "media" }
/** Files that suit an attribute; other attributes accept any file. */
export function files_for(key: string, paths: string[]): string[] {
    const pattern = Object.hasOwn(kind_of, key) ? groups[kind_of[key]] : undefined
    return paths.filter(path => !pattern || pattern.test(path))
}

export function pick_file(paths: string[], t: (key: string) => string): Promise<string | null> {
    return new Promise(resolve => {
        const dialog = document.createElement("dialog"), head = document.createElement("header"), search = document.createElement("input"), close = document.createElement("button"), list = document.createElement("ul"), body = document.createElement("div")
        dialog.className = "cms_dialog"; body.className = "cms_body"; search.type = "search"; search.placeholder = t("search"); search.setAttribute("aria-label", t("search"))
        close.type = "button"; close.textContent = t("close")
        const done = (value: string | null) => { dialog.close(); dialog.remove(); resolve(value) }
        const draw = () => {
            const found = paths.filter(path => path.toLowerCase().includes(search.value.toLowerCase()))
            list.replaceChildren(...found.map(path => {
                const item = document.createElement("li"), button = document.createElement("button")
                // Entry links are written from the site folder.
                button.type = "button"; button.textContent = path.replace(/^content\//, ""); button.addEventListener("click", () => done(path.replace(/^content/, "")))
                item.append(button); return item
            }))
            if (!found.length) list.textContent = t("none")
        }
        search.addEventListener("input", draw); close.addEventListener("click", () => done(null))
        dialog.addEventListener("cancel", event => { event.preventDefault(); done(null) })
        dialog.addEventListener("keydown", event => event.stopPropagation())
        head.append(search, close); body.append(list); dialog.append(head, body); document.body.append(dialog); draw(); dialog.showModal()
    })
}
