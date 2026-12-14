/** Inline branch glyph also works with cached font subsets. */
export function version_icon(): HTMLSpanElement {
    const icon = document.createElement("span")
    icon.className = "desk_menu_tab_icon"; icon.setAttribute("aria-hidden", "true"); icon.dataset.versionIcon = ""
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "1em"); svg.setAttribute("height", "1em")
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "2")
    const path = document.createElementNS(svg.namespaceURI, "path")
    path.setAttribute("d", "M6 7v10M18 7v2a4 4 0 0 1-4 4h-4a4 4 0 0 0-4 4M9 4a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9 20a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM21 4a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z")
    svg.append(path); icon.append(svg); return icon
}
