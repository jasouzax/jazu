/* Shared item trees for working media operations; controls stay with their document, never in a menu toolbar. */
import type { Field, Options } from "../conversion/graph.ts"
import { state, text } from "../index.ts"

export function settings_item(name: string, icon = "edit", open = false): { article: HTMLElement, body: HTMLElement, children: HTMLElement } {
    const article = document.createElement("article"), box = document.createElement("details"), head = document.createElement("summary"), mark = document.createElement("span"), title = document.createElement("h3"), body = document.createElement("div"), children = document.createElement("ul")
    article.className = "desk_side_item desk_settings_item"; box.className = "desk_side_item_box"; box.open = open
    head.className = "desk_side_item_head"; mark.className = "desk_side_item_icon"; mark.setAttribute("aria-hidden", "true"); mark.textContent = state.data?.icons?.[icon] || state.data?.icons?.window || ""
    title.className = "desk_side_item_name"; title.textContent = name; head.append(mark, title)
    body.className = "desk_side_item_body desk_settings_body"; children.className = "desk_side_item_sub"
    box.append(head, body, children); article.append(box)
    return { article, body, children }
}
export function append_settings(parent: HTMLElement, fields: Field[], values: Options = {}): void {
    const groups = new Map<string, Field[]>()
    for (const field of fields) {
        const name = /width|height/.test(field.key) ? "Dimension" : /rotation|flip|rotate/.test(field.key) ? "Rotation" : /crop/.test(field.key) ? "Crop" : /quality|compress/.test(field.key) ? "Compression" : /brightness|contrast|saturation|background/.test(field.key) ? "Color" : /start|duration/.test(field.key) ? "Trim" : /gain|fade|bitrate/.test(field.key) ? "Audio" : /pages/.test(field.key) ? "Pages" : "Settings"
        groups.set(name, [...(groups.get(name) || []), field])
    }
    if (!fields.length) return
    const group = settings_item(text(fields.some(field => field.key.startsWith("image_")) ? "media_group_image" : fields.some(field => field.key.startsWith("pdf_")) ? "media_group_document" : "media_group_media"), "view", true)
    parent.append(group.article)
    for (const [name, entries] of groups) {
        const section = settings_item(text(`media_group_${name.toLowerCase()}`), "edit", name === groups.keys().next().value), li = document.createElement("li")
        for (const field of entries) {
            const label = document.createElement("label"), caption = document.createElement("span"), input = field.choices ? document.createElement("select") : document.createElement("input")
            const captions: Record<string, string> = { image_width: "Width", image_height: "Height", image_rotation: "Angle (degrees)", image_quality: "Quality (0–1)", image_background: "Background", image_crop: "Region (x, y, width, height)", image_flip: "Flip", image_brightness: "Brightness (%)", image_saturation: "Saturation (%)" }
            const label_key = `conversion_field_${field.key}`, translated = text(label_key), field_label = translated === label_key ? field.label : translated
            caption.textContent = translated === label_key ? captions[field.key] || field.label : translated; input.name = field.key
            if (input instanceof HTMLInputElement) input.type = field.type || "text"
            if (input instanceof HTMLSelectElement) for (const choice of field.choices!) {
                const option = document.createElement("option"), choice_key = `conversion_choice_${choice.value}`, translated = text(choice_key)
                option.value = choice.value; option.textContent = translated === choice_key ? choice.label : translated; input.append(option)
            }
            input.value = values[field.key] ?? field.value; input.title = field_label
            if (input instanceof HTMLInputElement && field.key === "image_crop") input.placeholder = "0,0,800,600"
            if (input instanceof HTMLInputElement && field.key === "image_background") input.placeholder = text("media_transparent")
            input.setAttribute("aria-label", field_label)
            for (const attr of ["min", "max", "step"] as const) if (field[attr]) input.setAttribute(attr, field[attr])
            label.append(caption, input); section.body.append(label)
        }
        li.append(section.article); group.children.append(li)
    }
}
