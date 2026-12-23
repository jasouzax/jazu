/* The Site tab: a form over the editable values of config.json. */
import type { Editor_Command } from "../../shared/content/editor.ts"

const names: Record<string, [string, string]> = {
    site_name: ["Site name", "サイト名"], base_url: ["Website address", "サイトのアドレス"], default_theme: ["Default theme", "標準テーマ"],
    "owner.name": ["Owner name", "所有者名"], "owner.email": ["Owner email", "所有者のメール"], "owner.location": ["Location", "所在地"], "owner.github": ["GitHub user", "GitHubユーザー名"],
}
type Send = (input: Omit<Editor_Command, "path" | "lang">) => Promise<any>

export async function settings_view(send: Send, ja: boolean, labels: { save: string, note: string }, run: (task: () => Promise<void>) => void, dirty: (value: boolean) => void, saved: () => Promise<void>): Promise<HTMLElement> {
    const data = await send({ action: "settings_read" }) as { revision: string, values: Record<string, string>, themes: string[] }
    const root = document.createElement("div"), note = document.createElement("p"), save = document.createElement("button")
    root.className = "cms_node"; note.textContent = labels.note; root.append(note)
    const controls = Object.entries(data.values).map(([key, value]) => {
        const label = document.createElement("label"), name = document.createElement("span")
        name.textContent = names[key]?.[ja ? 1 : 0] ?? key
        const control = key === "default_theme" ? document.createElement("select") : document.createElement("input")
        if (control instanceof HTMLSelectElement) control.append(...data.themes.map(theme => new Option(theme, theme)))
        control.value = value; control.addEventListener("input", () => dirty(true))
        label.append(name, control); root.append(label)
        return [key, control] as const
    })
    save.type = "button"; save.textContent = labels.save
    save.addEventListener("click", () => run(async () => {
        const changes = Object.fromEntries(controls.filter(([key, control]) => control.value !== data.values[key]).map(([key, control]) => [key, control.value]))
        await send({ action: "settings_write", revision: data.revision, text: JSON.stringify(changes) })
        dirty(false); await saved()
    }))
    root.append(save)
    return root
}
