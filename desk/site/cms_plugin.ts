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
        "plugin.xml": `<plugin id="${tag}" version="1" build="build.js">\n    <component tag="${tag}" label="${tag.replace(/_/g, " ")}" fields="title, text:long" required="title"/>\n</plugin>\n`,
        "build.js": `// Runs while pages are built. Escape every authored value.\nexport const render = {\n    ${tag}: (node, { escape }) => \`<section><h2>\${escape(node.attrs.title ?? "")}</h2><p>\${escape(node.attrs.text ?? "")}</p></section>\`,\n}\n`,
    }
}
