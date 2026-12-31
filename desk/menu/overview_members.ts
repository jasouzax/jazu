/** Accessible author chips. The Overview owns transactions; this control only edits its supplied membership list. */
import type { Content_Member } from "../../shared/content/project_authors.ts"
import { author_address } from "../../shared/content/project_authors.ts"
import { state, text } from "../index.ts"
export function author_chips(members: Content_Member[], editable: boolean, changed: (members: Content_Member[]) => void): HTMLElement {
    const group = document.createElement("span"); group.className = "desk_overview_authors"; group.setAttribute("role", "group"); group.ariaLabel = text("site_project_authors")
    const button = (label: string, action: () => void, caption = label) => { const node = document.createElement("button"); node.type = "button"; node.textContent = caption; node.ariaLabel = node.title = label; node.addEventListener("click", action); return node }
    const draw = (member: Content_Member, index: number, rename = false) => {
        const chip = document.createElement("span"); chip.className = "desk_author_chip"; chip.dataset.author = member.email
        const apply = (value: Content_Member | null) => { const next = structuredClone(members); if (value) next[index] = value; else next.splice(index, 1); changed(next) }
        const name = button(member.name ? `${member.name} (${member.email})` : member.email, () => { if (editable && !member.admin) { const next = draw(member, index, true); chip.replaceWith(next); next.querySelector("input")?.focus() } }, member.email)
        name.disabled = !editable || !!member.admin; name.className = "desk_author_address"
        const field = document.createElement("input"); field.type = "email"; field.value = member.email; field.ariaLabel = text("site_author_email"); field.required = true
        field.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); save.click() } else if (event.key === "Escape") { event.stopPropagation(); if (!member.email) chip.remove(); else chip.replaceWith(draw(member, index)) } })
        const pen = button(text(member.write ? "site_author_write" : "site_author_read"), () => { if (rename) { member = { ...member, write: !member.write }; pen.setAttribute("aria-pressed", String(member.write)) } else apply({ ...member, write: !member.write }) }, state.data?.icons?.edit || "✎")
        pen.className = "desk_author_write"; pen.disabled = !editable || !!member.admin; pen.setAttribute("aria-pressed", String(member.write))
        const save = button(text("site_save"), () => {
            const email = author_address(field.value)
            field.setCustomValidity(!field.validity.valid || members.some((other, at) => at !== index && author_address(other.email) === email) ? text("site_author_invalid") : "")
            if (!field.reportValidity()) return
            apply({ email, write: member.write, ...(email === member.email ? { name: member.name } : {}) })
        }, state.data?.icons?.save || "✓")
        save.dataset.authorSave = ""
        field.addEventListener("input", () => field.setCustomValidity(""))
        chip.append(rename ? field : name, pen)
        if (member.admin) { const mark = document.createElement("span"); mark.className = "desk_author_admin"; mark.textContent = text("site_author_admin"); chip.append(mark) }
        else if (editable) chip.append(rename ? save : button(text("site_author_remove"), () => apply(null), "−"))
        return chip
    }
    members.forEach((member, index) => group.append(draw(member, index)))
    group.addEventListener("jazu:authors-apply", () => group.querySelector<HTMLButtonElement>("input ~ [data-author-save]")?.click())
    if (editable) group.append(button(text("site_author_add"), () => {
        const pending = group.querySelector("input")
        if (pending) { pending.focus(); return }
        const chip = draw({ email: "", write: false }, members.length, true); group.insertBefore(chip, group.lastElementChild); chip.querySelector("input")?.focus()
    }, "+"))
    return group
}
