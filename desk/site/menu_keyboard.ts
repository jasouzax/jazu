/* One keyboard owner for menu lists, tab strips and toolbars.
 * Native disclosure and action handlers own behavior; this module owns focus and key routing.
 * Editing fields keep native keys. Dynamic lists recover focus using their existing row identities.
 */
const groups = '#head_tabs, .desk_side_tabs, [role="toolbar"], .site_foot_group, .desk_program_buttons, .desk_program_tabs, .desk_map_tool_group, .desk_side_page, .list_drop'
const controls = 'button, a[href], summary, [role="tab"], input[type="radio"], input[type="checkbox"]'

export function init_menu_keyboard(): void {
    const positions = new WeakMap<Element, { element: HTMLElement, key: string, index: number }>()
    let focused: HTMLElement | null = null
    const candidates = (group: Element) => [...group.querySelectorAll<HTMLElement>(controls)]
        .filter(item => item.closest(groups) === group && !item.closest('form, [contenteditable="true"]') && (!item.closest('summary') || item.matches('summary')))
    const visible = (item: HTMLElement) => {
        if (item.matches(':disabled, [aria-disabled="true"]') || item.closest('[hidden], [inert]')) return false
        // A summary can itself be inside another closed disclosure.
        for (let closed = item.closest('details:not([open])'); closed; closed = closed.parentElement?.closest('details:not([open])') ?? null) {
            if (!closed.querySelector(':scope > summary')?.contains(item)) return false
        }
        return !!item.getClientRects().length
    }
    const identity = (item: HTMLElement) => {
        const row = item.closest<HTMLElement>('.desk_side_item')
        return [row?.dataset.computeId, row?.dataset.routerId, row?.dataset.entryId, row?.dataset.path,
            item.tagName, item.getAttribute('data-act'), item.getAttribute('aria-label'), item.textContent?.trim()].join('\0')
    }
    const remember = (group: Element, item: HTMLElement, list: HTMLElement[]) => {
        positions.set(group, { element: item, key: identity(item), index: list.indexOf(item) })
        for (const control of candidates(group)) {
            const index = control === item ? 0 : -1
            if (control.getAttribute('tabindex') !== String(index)) control.tabIndex = index
        }
    }
    const rove = () => {
        // Measure all groups before changing tab stops: interleaved reads/writes force repeated layout.
        const snapshots = [...document.querySelectorAll(groups)].map(group => {
            const all = candidates(group)
            return { group, all, list: all.filter(visible), saved: positions.get(group) }
        })
        // A disclosure row has one focus stop, including when its caption is a live link.
        for (const item of document.querySelectorAll<HTMLElement>('summary a[href], summary button, summary [role="tab"]')) {
            if (item.closest(groups) && item.tabIndex !== -1) item.tabIndex = -1
        }
        for (const { group, all, list, saved } of snapshots) {
            let active = list.find(item => item === document.activeElement) ?? list.find(item => item.tabIndex === 0) ?? list.find(item => item === saved?.element) ?? list[0]
            const recover = saved && focused === saved.element && !list.includes(saved.element)
                && (document.activeElement === document.body || document.activeElement === saved.element)
            if (recover && list.length) {
                const parent = saved.element.closest('details:not([open])')?.querySelector<HTMLElement>(':scope > summary')
                active = parent && list.includes(parent) ? parent : list.find(item => identity(item) === saved.key) ?? list[Math.min(saved.index, list.length - 1)]
            }
            for (const item of all) {
                const index = item === active ? 0 : -1
                if (item.getAttribute('tabindex') !== String(index)) item.tabIndex = index
            }
            if (group.matches('.desk_side_page')) for (const item of list) {
                if (item.matches('summary') && item.getAttribute('aria-keyshortcuts') !== 'Enter Space') item.setAttribute('aria-keyshortcuts', 'Enter Space')
            }
            if (active) remember(group, active, list)
            if (recover && active) active.focus()
        }
    }
    let frame = 0
    const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; rove() }) }
    const observer = new MutationObserver(changes => {
        if (changes.some(change => {
            const target = change.target instanceof Element ? change.target : change.target.parentElement
            if (target?.closest(groups)) return true
            if (change.type === 'attributes') return !!target?.querySelector(groups)
            return [...change.addedNodes, ...change.removedNodes].some(node => node instanceof Element && (node.matches(groups) || node.querySelector(groups)))
        })) schedule()
    })
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'disabled', 'inert'] })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    document.addEventListener('toggle', schedule, true)
    document.addEventListener('jazu:page', rove)
    window.addEventListener('resize', rove)
    document.addEventListener('focusin', event => {
        focused = event.target as HTMLElement
        const group = focused.closest(groups)
        if (!group) return
        const list = candidates(group).filter(visible)
        if (list.includes(focused)) remember(group, focused, list)
    })
    document.addEventListener('keydown', event => {
        if (event.key === 'Tab') { rove(); return }
        if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
        const target = event.target as HTMLElement, group = target.closest(groups)
        if (!group || target.closest('textarea, select, [contenteditable="true"], input:not([type="radio"]):not([type="checkbox"])')) return
        const list = candidates(group).filter(visible), row = target.closest<HTMLElement>('summary') ?? target
        const index = list.indexOf(row)
        if (index < 0) return
        const tree = group.matches('.desk_side_page'), box = row.matches('summary') ? row.parentElement as HTMLDetailsElement : null
        if (tree && box && event.key === ' ') {
            event.preventDefault(); box.open = !box.open; rove(); return
        }
        if (event.key === 'Enter' && tree && box) {
            event.preventDefault()
            box.open = true
            const action = row.querySelector<HTMLElement>('a[href], button:not(:disabled)') ?? row
            action.click()
            // Native summary activation toggles disclosure; Enter always leaves it expanded.
            box.open = true
            rove(); return
        }
        if (event.key === ' ' && !tree && (box || row.matches('a[href]'))) {
            event.preventDefault()
            // Summary captions can expose a link/button; other rows already have delegated click actions.
            const action = box ? row.querySelector<HTMLElement>('a[href], button:not(:disabled)') ?? row : row
            action.click(); return
        }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        let next: HTMLElement | undefined
        if (tree && box && event.key === 'ArrowRight') {
            if (!box.open) box.open = true
            else next = list.slice(index + 1).find(item => box.contains(item))
        } else if (tree && event.key === 'ArrowLeft') {
            if (box?.open) box.open = false
            else next = row.parentElement?.parentElement?.closest('details')?.querySelector<HTMLElement>(':scope > summary') ?? undefined
        } else {
            next = list[event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1
                : (index + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length]
        }
        if (next && list.includes(next)) { remember(group, next, list); next.focus() }
        else rove()
    })
    rove()
}
