/* Public project desk: files, research and repository history. */
import type { xml_node } from "../../shared/content/xml.ts"
import type { site_model } from "../load/model.ts"
import { paper_of, point_paths, point_summary } from "../../shared/research/paper.ts"
import { ui_text } from "../load/model.ts"
import { element } from "./objects.ts"
import { pipeline_children } from "./project/pipeline.ts"

export function project_children(model: site_model, object: xml_node, children: xml_node[]): void {
const id = object.attrs.id
    const folder = (name: string, children: xml_node[] = []): xml_node =>
        element("entry", { name, type: "Folder" }, object, children)
    const root = folder("/", ["bin", "boot", "dev", "etc", "home", "lib", "media", "mnt", "opt", "proc", "root", "run", "sbin", "srv", "sys", "tmp", "usr", "var"].map(name =>
        folder(name, name === "home" ? [folder("user")] : name === "srv" ? [folder("projects", [folder(id)])] : [])))
    children.unshift(element("menu", { name: "Files", path: "file:///" }, object, [root]))
    const research = object.children.find(node => node.tag === "research") ?? element("research", {}, object)
    if (research) {
        const paths = point_paths(research), lang = object.attrs.lang ?? model.config.default_language
        const point = (node: xml_node): xml_node => element("entry", {
            name: node.attrs.name, type: "Post", data: point_summary(node), point: paths.get(node)!, open: "true",
        }, node, node.children.filter(child => child.tag === "point").map(child => point(child)))
        const sections = research.children.filter(node => node.tag === "point").map(point)
        const catalog = paper_of({ id, name: object.attrs.name, private: object.attrs.private === "true", node: research }).entries
        if (catalog.length) sections.push(element("entry", { name: ui_text(model, lang, "site_paper_contents"), type: "Post", point: "c", open: "true",
            data: ["references:ref", "equations:equ", "algorithms:code", "figures:fig", "tables:table", "lists:ol", "footnotes:note"].filter(item => catalog.some(entry => entry.kind === item.split(":")[1])).map(item => item.split(":")[0]).join(", ") }, research))
        children.splice(1, 0, element("menu", { name: "Overview", path: "desk:overview" }, research, [...sections, element("map", { kind: "overview" }, research)]))
    }
    children.push(element("menu", { name: "Version", path: `https://repo.${new URL(model.config.base_url).hostname}/${id}/_/log` }, object))
    pipeline_children(model, object, children)
}
