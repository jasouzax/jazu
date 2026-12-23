/* A starter plugin for a new kind of page, packed as the ZIP the package installer accepts. */

/** A free plugin id and component tag. Installing an id that exists would replace that plugin. */
export function plugin_tag(title: string, packages: string[], components: string[]): string {
    const words = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 20)
    const base = `${words || "custom"}_block`
    let tag = base
    for (let index = 2; packages.includes(`plugin:${tag}`) || components.includes(tag); index++) tag = `${base}${index}`
    return tag
}

export function starter_files(tag: string): Record<string, string> {
    return {
        "plugin.xml": `<plugin id="${tag}" version="1" build="build.js" client="client.js">\n    <component tag="${tag}" label="${tag.replace(/_/g, " ")}" fields="title, text:long" required="title"/>\n</plugin>\n`,
        "build.js": `// Runs while pages are built. Escape every authored value.\nexport const render = {\n    ${tag}: (node, { escape }) => \`<section><h2>\${escape(node.attrs.title ?? "")}</h2><p>\${escape(node.attrs.text ?? "")}</p></section>\`,\n}\n`,
        "client.js": `// Runs in the browser for each ${tag} element on a page.\nexport const components = {\n    ${tag}(element, api) {},\n}\n`,
    }
}

const table = Array.from({ length: 256 }, (_, byte) => { let value = byte; for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1; return value >>> 0 })
const crc32 = (data: Uint8Array) => (data.reduce((crc, byte) => table[(crc ^ byte) & 255] ^ crc >>> 8, 0xffffffff) ^ 0xffffffff) >>> 0

/** An uncompressed ZIP of small text files. */
export function zip_files(files: Record<string, string>): Uint8Array<ArrayBuffer> {
    const encode = new TextEncoder(), parts: Uint8Array[] = [], central: Uint8Array[] = []
    let offset = 0
    const record = (size: number, fields: [number, number, number][]) => {
        const bytes = new Uint8Array(size), view = new DataView(bytes.buffer)
        for (const [at, width, value] of fields) width === 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true)
        return bytes
    }
    for (const [path, text] of Object.entries(files)) {
        const name = encode.encode(path), data = encode.encode(text), crc = crc32(data)
        const local = record(30, [[0, 4, 0x04034b50], [4, 2, 20], [14, 4, crc], [18, 4, data.length], [22, 4, data.length], [26, 2, name.length]])
        central.push(record(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [16, 4, crc], [20, 4, data.length], [24, 4, data.length], [28, 2, name.length], [42, 4, offset]]), name)
        parts.push(local, name, data)
        offset += local.length + name.length + data.length
    }
    const count = Object.keys(files).length
    const end = record(22, [[0, 4, 0x06054b50], [8, 2, count], [10, 2, count], [12, 4, central.reduce((sum, part) => sum + part.length, 0)], [16, 4, offset]])
    const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0))
    all.reduce((at, part) => { out.set(part, at); return at + part.length }, 0)
    return out
}
