/** Glyphs for the Computes map: a router, a computer and a filesystem must be told apart at a glance. */
const ns = "http://www.w3.org/2000/svg"
const shapes: Record<string, [string, Record<string, string>][]> = {
    router: [
        ["rect", { x: "3", y: "13", width: "18", height: "7", rx: "2" }],
        ["path", { d: "M7 13V7M17 13V7M7 7l-1.5-2M7 7l1.5-2M17 7l-1.5-2M17 7l1.5-2" }],
        ["circle", { cx: "7", cy: "16.5", r: "1", fill: "currentColor" }],
        ["circle", { cx: "11", cy: "16.5", r: "1", fill: "currentColor" }],
        ["path", { d: "M15 16.5h3" }],
    ],
    computer: [
        ["rect", { x: "3", y: "4", width: "18", height: "12", rx: "2" }],
        ["path", { d: "M9 20h6M12 16v4" }],
    ],
    filesystem: [
        ["ellipse", { cx: "12", cy: "6", rx: "8", ry: "3" }],
        ["path", { d: "M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" }],
    ],
}
export function node_kind_icon(kind: string | undefined): SVGSVGElement | null {
    const parts = kind ? shapes[kind] : undefined
    if (!parts) return null
    const icon = document.createElementNS(ns, "svg")
    icon.setAttribute("viewBox", "0 0 24 24")
    icon.setAttribute("class", "desk_map_icon desk_map_kind_icon")
    icon.setAttribute("aria-hidden", "true")
    icon.setAttribute("fill", "none")
    icon.setAttribute("stroke", "currentColor")
    icon.setAttribute("stroke-width", "2")
    icon.setAttribute("stroke-linecap", "round")
    icon.setAttribute("stroke-linejoin", "round")
    for (const [tag, attributes] of parts) {
        const part = document.createElementNS(ns, tag)
        for (const [name, value] of Object.entries(attributes)) part.setAttribute(name, value)
        icon.append(part)
    }
    return icon
}
