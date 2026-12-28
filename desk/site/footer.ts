/* Footer slots, grouped editor controls and displayed-content provenance.
 * Observe existing website and native transports; the footer never opens a guest connection.
 */
import { text } from '../index.ts'
import { desktop_environment, desktop_connection } from '../host/desktop.ts'
import { owner_link, on_owner_link, hosted_computer } from '../server/owner.ts'
import { realtime_state } from '../work/realtime.ts'
import { account_key, get_auth } from '../work/sign.ts'

export function mount_footer_editor(tools: HTMLElement): void {
    const slot = document.querySelector('.site_foot_editor')
    if (slot && tools.parentElement !== slot) slot.append(tools)
}
export function footer_group(...controls: HTMLElement[]): HTMLElement {
    const group = document.createElement('span')
    group.className = 'site_foot_group'; group.setAttribute('role', 'group'); group.append(...controls)
    return group
}
export function footer_badge(button: HTMLButtonElement, count: number, label = 'site_change_count'): void {
    let badge = button.querySelector<HTMLElement>('.site_foot_badge')
    if (!badge) { badge = document.createElement('span'); badge.className = 'site_foot_badge'; button.append(badge) }
    badge.textContent = String(count); badge.hidden = count === 0
    badge.setAttribute('aria-hidden', 'true')
    button.setAttribute('aria-description', text(label).replace('{count}', String(count)))
    button.classList.toggle('site_foot_active', count > 0 && !button.disabled)
}
/** Count changed fields and added/removed items, rather than keystrokes. */
export function change_count(before: unknown, after: unknown): number {
    if (JSON.stringify(before) === JSON.stringify(after)) return 0
    if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return 1
    const a = before as Record<string, unknown>, b = after as Record<string, unknown>
    if (typeof a.tag === 'string' && typeof b.tag === 'string' && a.attrs && b.attrs) {
        // Mixed XML text has two representations; it remains one editable body field.
        return Number(a.tag !== b.tag) + change_count(a.attrs, b.attrs) + change_count(a.children, b.children)
            + Number(a.text !== b.text || JSON.stringify(a.parts) !== JSON.stringify(b.parts))
    }
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].reduce((count, key) => count + change_count(a[key], b[key]), 0)
}

/** Adapt an existing settings form without changing its submit, validation or cancellation owner. */
export function mount_form_editor(form: HTMLFormElement, tools: HTMLElement, changed: (count: number) => void): () => void {
    const fields = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input:not([type="file"]), textarea, select')]
    const values = () => fields.map(field => field.value)
    const baseline = values(), undo: string[][] = [], redo: string[][] = []
    let previous = values(), preview = false
    const save = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    const actions = save.parentElement!, cancel = [...actions.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === text('site_cancel'))!
    const button = (label: string, action: () => void) => { const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.addEventListener('click', action); return button }
    const restore_fields = () => { for (const field of fields) field.disabled = false; preview = false; toggle.setAttribute('aria-pressed', 'false') }
    const history = (back: boolean) => {
        const from = back ? undo : redo, to = back ? redo : undo
        if (!from.length) return
        restore_fields(); to.push(values()); const value = from.pop()!
        fields.forEach((field, index) => { field.value = value[index] }); previous = values(); refresh()
    }
    const back = button(text('note_undo'), () => history(true)), forward = button(text('note_redo'), () => history(false))
    const toggle = button(text('site_overview_preview'), () => { preview = !preview; for (const field of fields) field.disabled = preview; toggle.setAttribute('aria-pressed', String(preview)) })
    const refresh = () => { const count = change_count(baseline, values()); changed(count); save.disabled = count === 0; back.disabled = !undo.length; forward.disabled = !redo.length; footer_badge(save, count) }
    const input = () => { const next = values(); if (change_count(previous, next)) { undo.push(previous); if (undo.length > 80) undo.shift(); redo.length = 0; previous = next }; refresh() }
    form.id ||= `site-editor-${crypto.randomUUID()}`
    save.type = 'submit'; save.setAttribute('form', form.id)
    const submit = () => { restore_fields() }
    save.addEventListener('click', submit); form.addEventListener('input', input)
    tools.dataset.editing = 'true'; tools.replaceChildren(footer_group(back, forward), footer_group(cancel, toggle, save)); mount_footer_editor(tools); refresh()
    const busy = new MutationObserver(() => { tools.inert = form.inert })
    busy.observe(form, { attributes: true, attributeFilter: ['inert'] })
    return () => { busy.disconnect(); restore_fields(); save.removeEventListener('click', submit); form.removeEventListener('input', input); tools.inert = false; tools.replaceChildren(); delete tools.dataset.editing }
}

type Connection_State = 'idle' | 'connecting' | 'ready' | 'offline'
let page_node = '', identity = '', signed_in = false, started = false
const connections = new Map<string, Connection_State>()
export function displayed_source(): string {
    const surface = [...document.querySelectorAll<HTMLElement>('.desk [data-footer-source]')]
        .find(surface => !surface.closest('[hidden]') && surface.getClientRects().length)
    if (surface) return surface.dataset.footerSource || ''
    return page_node
}
export function content_source(source = '', state: Connection_State = 'ready'): void {
    page_node = source; if (source) connections.set(source, state); paint_environment()
}
/** A cached view keeps its provenance while hidden; only a visible surface contributes a dependency. */
export function view_source(surface: HTMLElement, source = ''): void {
    if (source) { surface.dataset.footerSource = source; connections.set(source, 'ready') }
    else delete surface.dataset.footerSource
    paint_environment()
}
export function source_connection(source: string, state: Connection_State): void {
    if (!source || state === 'connecting' && connections.get(source) === 'ready') return
    connections.set(source, state); paint_environment()
}
function paint_environment(): void {
    const environment = document.querySelector<HTMLElement>('.site_foot_environment')
    if (!environment) return
    const native = desktop_environment(), local = hosted_computer() || /^(localhost|127\.|\[?::1\]?)/.test(location.hostname)
    const node = displayed_source()
    const link = owner_link(), remote = node && !native && !local
    const server = node ? link?.servers.find(server => server.id === node) : undefined
    const live = realtime_state()
    let state: Connection_State = node ? server ? link?.connected && server.online ? 'ready' : 'offline' : connections.get(node) || 'connecting'
        : native ? desktop_connection() : live !== 'idle' ? live : link?.connected && link.online ? 'ready' : signed_in ? 'connecting' : 'idle'
    if (state !== 'idle' && !navigator.onLine && (!native || !!node)) state = 'offline'
    environment.dataset.state = state
    environment.title = text(`site_connection_${state}`)
    const label = environment.querySelector('.site_foot_source')!
    label.textContent = native || (remote ? `node ${node}` : local ? location.host.replace(/^localhost(?=:|$)/, '127.0.0.1') : location.host)
    environment.setAttribute('aria-label', `${label.textContent}: ${environment.title}`)
}
export function init_footer(): void {
    if (started) return
    started = true
    let release = () => {}
    const bind = (link: ReturnType<typeof owner_link>) => {
        release()
        const off_state = link?.on_state(paint_environment), off_servers = link?.on('servers', paint_environment)
        release = () => { off_state?.(); off_servers?.() }
        paint_environment()
    }
    on_owner_link(bind); bind(owner_link())
    let pending = false, observed: Element | null = null
    const schedule = () => { if (!pending) { pending = true; queueMicrotask(() => { pending = false; paint_environment() }) } }
    const observer = new MutationObserver(schedule)
    const observe = () => {
        const desk = document.querySelector('.desk[data-site-desk]')
        if (desk !== observed) { observer.disconnect(); observed = desk; if (desk) observer.observe(desk, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-footer-source'] }) }
        schedule()
    }
    const auth = async () => { const auth = await get_auth(), next = account_key(auth); signed_in = !!auth.user; if (identity !== next || !signed_in) { identity = next; connections.clear(); content_source() }; paint_environment() }
    document.addEventListener('jazu:page', observe)
    document.addEventListener('jazu:site-selected', schedule)
    for (const name of ['jazu:desktop', 'jazu:realtime-state']) document.addEventListener(name, paint_environment)
    document.addEventListener('jazu:auth', () => { void auth().catch(console.error) })
    window.addEventListener('online', paint_environment); window.addEventListener('offline', paint_environment)
    observe(); paint_environment(); void auth().catch(console.error)
}
