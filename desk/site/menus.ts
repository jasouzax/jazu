export function filter_list(input: HTMLInputElement): void {
    const drop = input.closest(".list_drop")!
    const query = input.value.trim().toLowerCase()
    let hits = 0
    for (const item of drop.querySelectorAll<HTMLElement>(".list_drop_li")) {
        const hit = query ? (item.textContent ?? "").toLowerCase().includes(query) : !item.hasAttribute("data-default-hidden")
        item.hidden = !hit
        if (hit) hits++
    }
    const empty = drop.querySelector<HTMLElement>(".list_drop_empty")
    if (empty) empty.hidden = hits > 0
}

export function init_filters(): void {
    // With JS the click-away layer must not consume the first click on another control.
    document.addEventListener("pointerdown", event => {
        const target = event.target as Element
        for (const open of document.querySelectorAll<HTMLDetailsElement>("details.list[open]:has(> .list_drop)")) {
            if (!open.contains(target)) open.open = false
        }
    }, true)
    document.addEventListener("toggle", event => {
        const details = event.target as HTMLDetailsElement
        if (!details.matches?.("details.list[open]:has(> .list_drop)")) return
        const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180
        const drop = details.querySelector<HTMLElement>(":scope > .list_drop")
        if (duration && drop && details.closest("#head") && matchMedia("(orientation: portrait)").matches) {
            const origin = details.querySelector("summary")!.getBoundingClientRect(), destination = drop.getBoundingClientRect()
            const offset = Math.max(-24, Math.min(24, origin.left + origin.width / 2 - destination.left - destination.width / 2))
            drop.animate([{ opacity: 0, transform: `translate(${offset}px, -6px)` }, { opacity: 1, transform: "none" }], { duration, easing: "ease-out" })
        }
        details.querySelectorAll<HTMLElement>(":scope > .list_drop > li:not([hidden])").forEach((row, index) => {
            row.animate([{ opacity: 0, transform: "translateX(-6px)" }, { opacity: 1, transform: "none" }], { duration, delay: Math.min(index, 6) * (duration ? 20 : 0), fill: "backwards" })
        })
    }, true)
    document.addEventListener("input", event => {
        const input = event.target as HTMLElement
        if (input.matches(".list_drop_search input")) filter_list(input as HTMLInputElement)
    })
    document.addEventListener("keydown", event => {
        if (event.isComposing) return
        const target = event.target as HTMLElement
        if (event.key === "Escape") close_open_lists(target)
        if (event.key !== "Enter" || !target.matches(".list_drop_search input")) return
        event.preventDefault()
        target.closest(".list_drop")!.querySelector<HTMLElement>(".list_drop_li:not([hidden]) a")?.click()
    })
    document.addEventListener("toggle", event => {
        const details = event.target as HTMLDetailsElement
        const input = details.matches?.("details.list:not([open])") && details.querySelector<HTMLInputElement>(".list_drop_search input")
        if (input && input.value) {
            input.value = ""
            filter_list(input)
        }
    }, true)
}

function close_open_lists(target: HTMLElement): void {
    const open = target.closest<HTMLDetailsElement>("details.list[open]:not(#head_menu)") ?? document.querySelector<HTMLDetailsElement>("details.list[open]:not(#head_menu)")
    if (!open) return
    open.open = false
    open.querySelector<HTMLElement>("summary")?.focus()
}

// navigator.clipboard only exists in a secure context (https / localhost) and can be refused; the selection + execCommand path
// still works on a plain http preview and in older browsers, so the button never silently does nothing.
async function copy_text(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text)
            return true
        }
    } catch { /* fall through to the selection fallback */ }
    const area = document.createElement("textarea")
    area.value = text
    area.setAttribute("readonly", "")
    area.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none"
    document.body.append(area)
    area.select()
    area.setSelectionRange(0, text.length)
    let ok = false
    try {
        ok = document.execCommand("copy")
    } catch { /* ok stays false */ }
    area.remove()
    return ok
}

const copy_timers = new WeakMap<HTMLElement, number>()

export function init_copy(): void {
    document.addEventListener("click", async event => {
        const button = (event.target as HTMLElement).closest<HTMLElement>("[data-copy]")
        if (!button) return
        const status = document.getElementById("contact_status")
        const label = button.querySelector<HTMLElement>("span")
        const idle = label?.dataset.idle ?? label?.textContent ?? ""
        if (label) label.dataset.idle = idle
        const ok = await copy_text(button.dataset.copy ?? "")
        const message = (ok ? button.dataset.copied : button.dataset.copy_failed) ?? ""
        // visible feedback on the button itself, plus the live region for screen readers
        if (label) label.textContent = message
        button.classList.toggle("copied", ok)
        if (status) status.textContent = ok ? `${message} ${button.dataset.copy}` : message
        clearTimeout(copy_timers.get(button))
        copy_timers.set(button, window.setTimeout(() => {
            if (label) label.textContent = idle
            button.classList.remove("copied")
            if (status) status.textContent = ""
        }, 2000))
    })
}

export function init_chips(): void {
    const chips = (set: Element): HTMLInputElement[] => [...set.querySelectorAll<HTMLInputElement>(".chk")]
    const sync = (set: Element): void => {
        set.querySelector(".chip_all")?.setAttribute("aria-pressed", String(chips(set).every(chip => chip.checked)))
    }
    document.addEventListener("click", event => {
        const all = (event.target as HTMLElement).closest(".chip_all")
        if (!all) return
        const set = all.closest(".stackset")!
        const on = !chips(set).every(chip => chip.checked)
        for (const chip of chips(set)) chip.checked = on
        sync(set)
    })
    document.addEventListener("change", event => {
        const target = event.target as HTMLElement
        const set = target.closest?.(".stackset")
        if (set && target.matches(".chk")) sync(set)
    })
}

export function init_live_time(): void {
    const update = (): void => {
        for (const node of document.querySelectorAll<HTMLTimeElement>("[data-live-time]")) {
            const zone = node.dataset.tz || undefined
            const now = new Date()
            node.textContent = new Intl.DateTimeFormat(document.documentElement.lang || "en", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(now)
            node.dateTime = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(now)
        }
    }
    update()
    setInterval(update, 30000)
}

// Sound/Mute. The choice lives on <html> (shared by separate bundles, and works with storage blocked) and in storage;
// with neither, the server-rendered radio (config `sfx.enabled_default`) decides.
export function sound_enabled(): boolean {
    let choice = document.documentElement.dataset.sfx
    try { choice ??= localStorage.getItem("jazu_sfx") ?? undefined } catch {}
    if (choice === "on" || choice === "off") return choice === "on"
    return (document.getElementById("theme_audio_audio") as HTMLInputElement | null)?.defaultChecked ?? false
}

export function save_sound(enabled: boolean): void {
    const choice = enabled ? "on" : "off"
    document.documentElement.dataset.sfx = choice
    try { localStorage.setItem("jazu_sfx", choice) } catch {}
}

// The header is server-rendered with the site's default theme and mode checked, and a page swap re-renders it, so after the stored choice
// (or a swap) the radios are brought back in line with what <html> says is active.
export function sync_theme_radios(): void {
    const root = document.documentElement
    const theme = document.getElementById(`theme_name_${root.dataset.theme}`) as HTMLInputElement | null
    const mode = document.getElementById(`theme_state_${root.dataset.mode}`) as HTMLInputElement | null
    if (theme) theme.checked = true
    if (mode) mode.checked = true
    const sound = document.getElementById(sound_enabled() ? "theme_audio_audio" : "theme_audio_mute") as HTMLInputElement | null
    if (sound) sound.checked = true
}
