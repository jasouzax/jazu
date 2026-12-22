/* Notification history in the header, for every visitor. Entries live in memory only. */
type Notice = { key: string, title: string, body: string, href?: string, open?: () => unknown, dismiss?: () => unknown }

export function init_notice_tray(): void {
    const notices = new Map<string, Notice>(), unread = new Set<string>()
    const paint = () => {
        const box = document.querySelector<HTMLDetailsElement>("#head_tray_notices")
        if (!box) return
        box.hidden = false
        const summary = box.querySelector("summary")!, menu = box.querySelector("ul")!
        if (box.open) unread.clear()
        if (unread.size) summary.dataset.count = String(unread.size); else delete summary.dataset.count
        if (!box.open) return
        const row = (node: HTMLElement) => { const item = document.createElement("li"); item.append(node); return item }
        const action = (title: string, note: string, run: () => void) => {
            const node = document.createElement("button"), label = document.createElement("span"), small = document.createElement("small")
            node.type = "button"; label.textContent = title; small.textContent = note; label.append(small); node.append(label)
            node.addEventListener("click", run); return row(node)
        }
        const remove = (notice: Notice) => { notices.delete(notice.key); unread.delete(notice.key) }
        menu.replaceChildren(...[...notices.values()].reverse().map(notice => action(notice.title, notice.body, () => {
            remove(notice); notice.open?.(); paint()
            if (notice.href) location.assign(notice.href)
        })))
        if (notices.size) menu.append(action(box.dataset.clear ?? "Clear all", "", () => { for (const notice of [...notices.values()]) { notice.dismiss?.(); remove(notice) } paint() }))
        else { const empty = document.createElement("p"); empty.textContent = box.dataset.empty ?? ""; menu.append(row(empty)) }
        menu.dispatchEvent(new Event("toggle"))
    }
    document.addEventListener("jazu:notice", event => {
        const notice = (event as CustomEvent<Notice>).detail, old = notices.get(notice.key)
        // A repeated report of the same entry changes nothing.
        if (old && old.title === notice.title && old.body === notice.body) return
        notices.set(notice.key, notice); unread.add(notice.key)
        if (notices.size > 50) notices.delete(notices.keys().next().value!)
        paint()
    })
    const drop = (match: (key: string) => boolean) => {
        let changed = false
        for (const key of notices.keys()) if (match(key)) { notices.delete(key); unread.delete(key); changed = true }
        if (changed) paint()
    }
    document.addEventListener("jazu:notice-gone", event => { const { key } = (event as CustomEvent<{ key: string }>).detail; drop(item => item === key) })
    document.addEventListener("jazu:signed-out", () => drop(key => key.startsWith("site:")))
    document.addEventListener("toggle", event => { if (event.target instanceof HTMLDetailsElement && event.target.id === "head_tray_notices" && event.target.open) paint() }, true)
    document.addEventListener("jazu:page", paint)
    paint()
}
