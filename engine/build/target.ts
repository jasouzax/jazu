/** A compatible output snapshot avoids recompiling global assets for one-file content edits. */
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, readdirSync, statSync, realpathSync, unlinkSync } from "node:fs"
import { dirname, join, resolve, relative, extname } from "node:path"
import { randomUUID } from "node:crypto"
import { setImmediate as next_turn } from "node:timers/promises"
import type { build_options, build_result } from "./build.ts"
import type { site_model, page } from "../load/model.ts"
import { page_url } from "../load/model.ts"
import type { page_assets } from "../tags/page.tsx"
import type { page_style } from "../style/page.tsx"
import { emit_page_styles, page_style_text } from "../style/page.tsx"
import { select_print } from "../tags/print/model.ts"
import { build_expertise, scss_data } from "../tags/expertise/model.ts"
import { sha256 } from "../../shared/util.ts"
import { inside, output_file } from "../../shared/paths.ts"
import { source_root } from "./source.ts"
import { page_hash, shared_hash, serialize_node } from "./graph.ts"
import { write_files } from "./write.ts"
import { save_cache } from "./cache.ts"
import { fail_on_errors } from "../../shared/diag.ts"
import { nav_index } from "../seo/head.tsx"
import { brand_colors, cover_of, cover_slug, cover_files } from "../seo/cover.tsx"
import { generated_routes, page_route_names, render_page_routes, render_pwa_routes, prepare_route_assets } from "../routes/registry.ts"
import { generate as public_files } from "../routes/assets/fs/public.json.tsx"
import type { Retained_Asset } from "../routes/sw.js.ts"

type Prepared = Awaited<ReturnType<typeof prepare_route_assets>>
const key = (page: page) => `page:${page.lang}:${page.path}`
type State = {
    version: 1, out: string, stamp: string, inputs: Record<string, string>, renderer: string,
    assets: Omit<page_assets, "page_styles">, runtime: Prepared["runtime"], scss: string,
    styles: Record<string, { key: string, value: page_style[] }>, hashes: Record<string, string>,
    outputs: Record<string, Retained_Asset>, routes: Record<string, string[]>, covers: Record<string, string>, resources: string[]
}
const state_file = (root: string, out: string) => join(root, ".cache", "builds", sha256(resolve(out)).slice(0, 24) + ".json")
function put_state(root: string, out: string, state: State): void {
    const file = state_file(root, out), temporary = file + `.${randomUUID()}.tmp`
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(temporary, JSON.stringify({ ...state, out: resolve(out) })); renameSync(temporary, file)
}
function read_state(root: string, out: string): State | undefined {
    try {
        const state = JSON.parse(readFileSync(state_file(root, out), "utf8")) as State
        if (state.version !== 1 || state.out !== resolve(out) || !state.inputs || !state.outputs || !state.assets?.themes || !state.routes || !state.hashes || !state.styles || !state.runtime || !state.resources || !state.covers) return
        const digest = (value: unknown) => typeof value === "string" && /^[a-f\d]{64}$/.test(value)
        if (!digest(state.stamp) || !digest(state.renderer) || typeof state.scss !== "string" || typeof state.assets.inline_css !== "string" || typeof state.assets.boot_script !== "string" || !Object.values(state.inputs).every(digest) || !Object.values(state.runtime).every(value => typeof value === "string")) return
        if (!Array.isArray(state.resources) || state.resources.some(name => typeof name !== "string" || !state.outputs[name])) return
        for (const [name, entry] of Object.entries(state.outputs)) if (!entry || !digest(entry.revision) || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || !existsSync(output_file(out, name)) || statSync(output_file(out, name)).size !== entry.bytes) return
        for (const [id, names] of Object.entries(state.routes)) if (!id.startsWith("page:") || !Array.isArray(names) || names.some(name => typeof name !== "string" || !state.outputs[name])) return
        for (const entry of Object.values(state.styles)) if (!entry || !digest(entry.key) || !Array.isArray(entry.value) || entry.value.some(style => !style || typeof style.href !== "string" || typeof style.media !== "string")) return
        const manifest = JSON.parse(readFileSync(output_file(out, ".jazu_output.json"), "utf8")) as string[]
        if (!Array.isArray(manifest) || manifest.length !== Object.keys(state.outputs).length || manifest.some(name => !state.outputs[name] || !existsSync(output_file(out, name)))) return
        return state
    } catch { return }
}
export function promote_build_state(root: string, from: string, to: string): void {
    // The stage has already moved; do not require its former output paths to exist.
    try { const state = JSON.parse(readFileSync(state_file(root, from), "utf8")) as State; if (state.version === 1 && state.out === resolve(from)) put_state(root, to, state) } catch { /* Optional cache; the next build can fall back. */ }
}
export function target_file(options: build_options): string | undefined {
    if (!options.on) return
    const content = realpathSync(join(options.root, "content")), file = resolve(options.root, options.on)
    if (!inside(content, file) || !existsSync(file) || !statSync(file).isFile() || !inside(content, realpathSync(file)) || extname(file).toLowerCase() !== ".xml") throw new Error("make on requires an XML file inside content/")
    if (options.only_check) throw new Error("make on cannot run in check-only mode")
    return file
}
function stamp(model: site_model): string {
    // Compiled document/browser inputs and installed WASM assets; CLI/server sources do not feed them.
    const code = ["engine", "desk", "shared", "build"].map(name => input_tree(join(source_root, name)))
    for (const name of ["package.json", "package-lock.json"]) if (existsSync(join(source_root, name))) code.push({ [name]: file_stamp(join(source_root, name)) })
    return sha256(JSON.stringify([model.config, model.mode, model.build_date.toISOString().slice(0, 10), code]))
}
function file_stamp(file: string): string {
    const at = statSync(file, { bigint: true })
    return sha256([at.size, at.mtimeNs, at.ctimeNs, at.ino, at.mode].join(":"))
}
function input_tree(directory: string): Record<string, string> {
    const found: Record<string, string> = {}
    const visit = (directory: string): void => {
        for (const item of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            if (item.name.startsWith(".") || item.isSymbolicLink() || item.name === "node_modules") continue
            const file = join(directory, item.name)
            if (item.isDirectory()) visit(file)
            else if (item.isFile()) {
                // Unreferenced videos may be huge. Nanosecond ctime also detects restored mtimes.
                found[resolve(file)] = file_stamp(file)
            }
        }
    }
    if (existsSync(directory)) visit(directory); return found
}
const inputs = (model: site_model) => input_tree(model.content_dir)
function style_key(model: site_model, page: page, scss: string): string {
    const print = select_print(model, page), styles = page.node.children.filter(node => node.tag === "style")
    return sha256(JSON.stringify([scss, print ? serialize_node(print) : "", styles.length ? [page.path, styles.map(serialize_node), page_style_text(page)] : "", page.node.children.some(node => node.tag === "desk" && node.children.some(child => child.tag === "scene"))]))
}
function routes(model: site_model): Record<string, string[]> {
    return Object.fromEntries(model.pages.map(page => [key(page), [...page_route_names(page_url(model, page), model.config.render.spa_json), ...(!page.node.attrs.cover ? [`og/${cover_slug(model, page)}.png`] : [])]]))
}
function covers(model: site_model, colors: [string, string]): Record<string, string> {
    return Object.fromEntries(model.pages.map(page => [key(page), cover_of(model, page, colors).url]))
}
export function save_build_state(options: build_options, model: site_model, prepared: Prepared, hashes: Record<string, string>, renderer: string): void {
    try {
        const { page_styles, ...assets } = prepared.assets
        const scss = scss_data(prepared.expertise_by_lang.get(model.config.default_language) ?? null)
        const outputs = Object.fromEntries(Object.entries(hashes).filter(([name]) => name.startsWith("out:")).map(([name, revision]) => [name.slice(4), { revision, bytes: statSync(output_file(options.out, name.slice(4))).size }]))
        put_state(options.root, options.out, { version: 1, out: options.out, stamp: stamp(model), inputs: inputs(model), renderer, assets, runtime: prepared.runtime, scss,
            styles: Object.fromEntries(model.pages.map(page => [key(page), { key: style_key(model, page, scss), value: page_styles.get(page) ?? [] }])),
            hashes, outputs, routes: routes(model), covers: covers(model, prepared.themes[model.config.default_theme].colors), resources: [...model.resources.keys()].map(url => url.slice(1)) })
        model.sources?.save()
    } catch { /* Derived state is optional; successful output must remain usable without it. */ }
}

export async function target_build(options: build_options, model: site_model, file: string): Promise<build_result | string> {
    const baseline = resolve(options.baseline_out ?? options.out), state = read_state(options.root, baseline)
    if (!state || options.force) return "no compatible output snapshot"
    if (model.sources!.xml(file).some(root => !["page", "project", "event", "blog"].includes(root.tag))) return "the selected file contains shared resources"
    const current_stamp = stamp(model)
    await next_turn()
    const current_inputs = inputs(model)
    await next_turn()
    if (current_stamp !== state.stamp) return "shared code, configuration or build date changed"
    for (const name of new Set([...Object.keys(state.inputs), ...Object.keys(current_inputs)])) if (name !== resolve(file) && state.inputs[name] !== current_inputs[name]) return `another input changed: ${relative(options.root, name)}`
    const expertise_by_lang = new Map(Object.keys(model.config.languages).map(lang => [lang, build_expertise(model, lang)]))
    const scss = scss_data(expertise_by_lang.get(model.config.default_language) ?? null)
    if (scss !== state.scss) return "shared timeline layout changed"
    fail_on_errors(model.diag)
    const files = new Map<string, Buffer | string>(), outputs = { ...state.outputs }, hashes = { ...state.hashes }
    const page_styles = new Map<page, page_style[]>(), styles: State["styles"] = {}
    const known_styles = new Map(Object.values(state.styles).map(entry => [entry.key, entry.value]))
    for (const [index, page] of model.pages.entries()) {
        if (index % 16 === 0) await next_turn()
        const signature = style_key(model, page, scss)
        const value = known_styles.get(signature) ?? emit_page_styles({ ...model, pages: [page] }, files, scss).get(page) ?? []
        page_styles.set(page, value); styles[key(page)] = { key: signature, value }; known_styles.set(signature, value)
    }
    const nav = JSON.stringify(nav_index(model)), assets: page_assets = { ...state.assets, nav_index: nav, page_styles }
    files.set("assets/nav_index.json", nav); generated_routes.projects.generate(model, files)
    const shared = shared_hash(model, state.assets.inline_css + JSON.stringify(state.assets.themes[model.config.default_theme]) + JSON.stringify((await import("../tags/page/head.tsx")).theme_choices({ model, page: model.pages[0], lang: model.config.default_language, expertise: null })) + JSON.stringify(state.runtime) + options.build_date.toISOString().slice(0, 10), state.renderer)
    const next_routes = routes(model), remove = new Set<string>()
    for (const [id, names] of Object.entries(state.routes)) if (!next_routes[id]) { delete hashes[id]; names.forEach(name => remove.add(name)) }
    for (const name of state.resources) if (!model.resources.has("/" + name)) remove.add(name)
    let skipped = 0
    for (const [index, page] of model.pages.entries()) {
        if (index % 16 === 0) await next_turn()
        const expertise = expertise_by_lang.get(page.lang) ?? null
        const expertise_key = expertise ? JSON.stringify({ ...expertise, stack_defs: [...expertise.stack_defs] }) : ""
        const hash = page_hash(model, page, shared, expertise_key, JSON.stringify(page_styles.get(page) ?? []))
        if (hash === state.hashes[key(page)]) skipped++
        else render_page_routes(model, page, assets, expertise, files)
        hashes[key(page)] = hash
    }
    const colors = assets.themes[model.config.default_theme].colors, next_covers = covers(model, colors)
    const context = { model, files, colors, brand: brand_colors(model, colors), inline_css: assets.inline_css!, boot: assets.boot_script }
    for (const route of generated_routes.metadata) await route.generate(context)
    await cover_files(model, colors, files, new Set(model.pages.filter(page => next_covers[key(page)] !== state.covers[key(page)])))
    for (const [url, source] of model.resources) if (state.outputs[url.slice(1)]?.revision !== model.sources!.hash(source)) files.set(url.slice(1), readFileSync(source))
    public_files(model, files)
    fail_on_errors(model.diag)
    // Retain immutable/shared assets without reading their bytes into every editor build.
    for (const name of remove) { delete outputs[name]; delete hashes[`out:${name}`] }
    for (const name of files.keys()) remove.delete(name)
    for (const [name, data] of files) if (name.endsWith(".css")) files.set(name, (await import("../../shared/site_url.ts")).localize_css(typeof data === "string" ? data : data.toString("utf8"), name))
    const expertise_media = new Set([...expertise_by_lang.values()].flatMap(data => data?.entries.flatMap(entry => [entry.media, entry.poster]) ?? []))
    await render_pwa_routes(options.root, files, new Map(), model.config, expertise_media, outputs)
    const result = write_files(options.out, files, state.hashes)
    for (const [name, revision] of Object.entries(result.hashes)) { hashes[`out:${name}`] = revision; outputs[name] = { revision, bytes: statSync(output_file(options.out, name)).size } }
    for (const name of remove) { const target = output_file(options.out, name); if (existsSync(target) && statSync(target).isFile()) unlinkSync(target) }
    writeFileSync(output_file(options.out, ".jazu_output.json"), JSON.stringify(Object.keys(outputs)))
    const next: State = { ...state, out: options.out, stamp: current_stamp, inputs: current_inputs, assets: { ...state.assets, nav_index: nav }, styles, hashes, outputs, routes: next_routes, covers: next_covers, resources: [...model.resources.keys()].map(url => url.slice(1)) }
    try { put_state(options.root, options.out, next) } catch { /* A missing cache only costs a full rebuild next time. */ }
    model.sources?.save(); save_cache(options.root, hashes)
    return { model, diag: model.diag, written: result.written, skipped, pages: model.pages.length, targeted: true }
}
