/* Public project desk: files, research and repository history. */
import type { xml_node } from "../../shared/content/xml.ts"
import type { site_model } from "../load/model.ts"
import { plain_text } from "../../shared/research/paper.ts"
import { element } from "./objects.ts"
import { pipeline_children } from "./project/pipeline.ts"

export function project_children(model: site_model, object: xml_node, children: xml_node[]): void {
const id = object.attrs.id
    const folder = (name: string, children: xml_node[] = []): xml_node =>
        element("entry", { name, type: "Folder" }, object, children)
    const root = folder("/", ["bin", "boot", "dev", "etc", "home", "lib", "media", "mnt", "opt", "proc", "root", "run", "sbin", "srv", "sys", "tmp", "usr", "var"].map(name =>
        folder(name, name === "home" ? [folder("user")] : name === "srv" ? [folder("projects", [folder(id)])] : [])))
    children.unshift(element("menu", { name: "Files", path: "file:///" }, object, [root]))
    const research = object.children.find(node => node.tag === "research")
    if (research) {
        const point = (node: xml_node): xml_node => element("entry", {
            name: node.attrs.name, type: "Post", data: node.children.filter(child => child.tag === "p").map(child => plain_text(child)).join("\n\n"),
        }, node, node.children.filter(child => child.tag === "point").map(child => point(child)))
        const sections = research.children.filter(node => node.tag === "point").map(point)
        children.splice(1, 0, element("menu", { name: "Overview", path: "desk:overview" }, research, [...sections, element("map", { kind: "overview" }, research)]))
    }
    children.push(element("menu", { name: "Version", path: `https://repo.${new URL(model.config.base_url).hostname}/${id}/_/log` }, object))
    pipeline_children(model, object, children)
}
