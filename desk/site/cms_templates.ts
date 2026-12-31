/* Starting points for new entries and translations, with the text files they need. */
import type { Content_Block } from "../../shared/content/editor.ts"

/** A text file to create beside new entries, or to copy from `from`. */
export type Starter = { file: string, text?: string, from?: string }
const window_of = (path: string): Content_Block => ({ tag: "window", attrs: { path, type: "text/markdown", view: "true" }, text: "", children: [] })

export const slug_of = (title: string, fallback: string) => title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || fallback

export function new_entry(tag: string, title: string, lang: string, today: string, required: string[], used: Set<string>): { block: Content_Block, starters: Starter[] } {
    const base = slug_of(title, `${tag}-${today}`)
    let id = base
    for (let index = 2; used.has(id) || used.has(`/${id}`); index++) id = `${base}-${index}`
    const values: Record<string, string> = { path: `/${id}`, id, name: title, date: today, lang }
    const keys = new Set([...required, tag === "page" ? "path" : "id", "name", "lang", ...(tag === "page" ? [] : ["date"])])
    const attrs = Object.fromEntries([...keys].map(key => [key, values[key] ?? ""]))
    // New entries are saved in content/cms/, so their relative paths start there.
    const path = `${id}/index.md`
    const children = tag === "note" ? [{ tag: "research", attrs: { kind: "note" }, text: "", children: [] } as Content_Block] : tag === "project" ? [window_of(path)] : []
    return { block: { tag, attrs, text: "", children }, starters: tag === "project" ? [{ file: `content/cms/${path}`, text: `# ${title}\n` }] : [] }
}

/** Resolves a link written in an entry to its path inside the site folder, without a leading slash. */
export function content_target(value: string, file: string): string {
    const parts = value.startsWith("/") ? [] : file.slice(0, file.lastIndexOf("/")).split("/").slice(1)
    for (const part of value.split("/")) if (part === "..") parts.pop(); else if (part && part !== ".") parts.push(part)
    return parts.join("/")
}
const file_keys = new Set(["media", "poster", "image", "profile", "cover", "photo", "audio", "src", "path"])
/** Copies an entry for another language: links stay valid from content/cms/, and Markdown gets its own copy. */
export function translate_entry(source: Content_Block, file: string, lang: string): { block: Content_Block, starters: Starter[] } {
    const block = structuredClone(source), starters: Starter[] = []
    const visit = (node: Content_Block, root: boolean) => {
        for (const [key, value] of Object.entries(node.attrs)) {
            // A root `path` is the page address, not a file.
            if (!file_keys.has(key) || root && key === "path" || !/\.[a-z0-9]{1,8}$/i.test(value) || /^[a-z][a-z0-9+.-]*:/i.test(value)) continue
            let target = content_target(value, file)
            if (/\.md$/i.test(target)) {
                const from = `content/${target}`
                target = `${target.slice(0, -3).replace(/\.[a-z]{2}(-[A-Z]{2})?$/, "")}.${lang}.md`
                starters.push({ file: `content/${target}`, from })
            }
            node.attrs[key] = `/${target}`
        }
        node.children.forEach(child => visit(child, false))
    }
    visit(block, true)
    block.attrs.lang = lang
    return { block, starters }
}
