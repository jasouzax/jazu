type loading_state = { owners: Set<string>; revision: number }
type loading_window = Window & { jazu_loading?: loading_state; jazu_boot_css?: Promise<void>; jazu_signature_done?: Promise<void> }
const state = (): loading_state => (window as loading_window).jazu_loading ??= { owners: new Set(), revision: 0 }
export const motion_reduced = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches || !!document.querySelector("#motion_pause:checked")
const delay = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms))

/** Optional browser animations may suspend on hidden nodes; they must never retain an interaction lock. */
function animation_ready(animations: Animation[], limit = 1500): { finished: Promise<unknown>, cancel(): void } {
    let timer: ReturnType<typeof setTimeout>
    const deadline = new Promise<void>(done => { timer = setTimeout(done, limit) })
    const finished = Promise.race([Promise.allSettled(animations.map(animation => animation.finished)), deadline]).finally(() => clearTimeout(timer))
    return { finished, cancel: () => { clearTimeout(timer); animations.forEach(animation => animation.cancel()) } }
}

function busy(value: boolean): void {
    const main = document.getElementById("main-content")
    if (main) {
        main.setAttribute("aria-busy", String(value))
        const spa = document.documentElement.hasAttribute("data-spa") && main.querySelector('.desk[data-site-desk]')
        main.inert = value && !spa
        if (spa) for (const child of main.querySelectorAll<HTMLElement>('.desk[data-site-desk] > :not(.desk_side):not(.desk_gap)')) child.inert = value
    }
}

const content_targets = "#main-content, #head > :not(#head_signature):not(#head_tray), #head_tray > *, .site_foot"
// Wipe route content while the persistent sidebar, menu toggle and updated breadcrumbs stay interactive.
const page_targets = '#main-content:not(:has(.desk[data-site-desk])), #main-content > .desk[data-site-desk] > :not(.desk_side):not(.desk_gap), #head > :not(#head_signature):not(#head_tray):not(#head_path):not(#head_menu), .site_foot'

// During a page change a second, translucent signature draws itself in the middle of the screen while the page wipes away,
// then scales to 0.9 and fades out. The header signature is never touched, so nothing jumps between header and center.
// (The one-time intro on first load still moves the real signature: see start_signature_intro.)
export function page_signature(): { show(): Promise<void>; finish(): Promise<void>; cancel(): void } {
    let ghost: HTMLElement | null = null, drawn = false, released = false, fading: Promise<void> | null = null
    const remove = (): void => { ghost?.remove(); ghost = null }
    // After the page is ready the ghost scales to 0.9 and fades over 500ms, on top of the incoming wipe, so the screen is never blank.
    const fade_out = (box: HTMLElement): Promise<void> => fading ??= (async () => {
        const effect = box.animate([{ opacity: .5, transform: "scale(1)" }, { opacity: 0, transform: "scale(.9)" }], { duration: 500, easing: "ease-out", fill: "forwards" })
        await animation_ready([effect]).finished
        if (ghost === box) remove()
    })()
    return {
        async show() {
            const logo = document.getElementById("head_path_logo")
            if (ghost || motion_reduced() || !(logo instanceof SVGSVGElement)) return
            const clone = logo.cloneNode(true) as SVGSVGElement
            clone.removeAttribute("id")
            const box = document.createElement("div")
            box.id = "page_signature_ghost"
            box.setAttribute("aria-hidden", "true")
            box.append(clone)
            document.body.append(box)
            ghost = box
            const seconds = (value: string | null): number => value ? parseFloat(value) * (value.endsWith("ms") ? .001 : 1) : 0
            // Same frame-by-frame drawing as the intro, on the clone's own paths.
            clone.pauseAnimations()
            clone.setCurrentTime(0)
            const drawing: Animation[] = []
            let end = 0
            for (const tag of clone.querySelectorAll("animate,set")) {
                const target = tag.parentElement
                if (!target) continue
                const begin = seconds(tag.getAttribute("begin")) * 1000, length = seconds(tag.getAttribute("dur")) * 1000
                if (tag.getAttribute("attributeName") === "d") {
                    const values = tag.getAttribute("values")?.split(";") ?? []
                    const offsets = tag.getAttribute("keyTimes")?.split(";").map(Number)
                    if (!values.length) continue
                    drawing.push(target.animate(values.map((value, index) => ({ d: `path(${JSON.stringify(value)})`, offset: offsets?.[index] ?? index / Math.max(1, values.length - 1) })), { duration: length, delay: begin, fill: "forwards" }))
                } else if (tag.getAttribute("attributeName") === "visibility") {
                    drawing.push(target.animate([{ visibility: tag.getAttribute("to") ?? "visible" }], { duration: 0, delay: begin, fill: "forwards" }))
                }
                end = Math.max(end, begin + length)
            }
            // Squeeze the whole drawing into ~420ms so it completes inside the 500ms wipe.
            const rate = end > 420 ? end / 420 : 1
            for (const animation of drawing) animation.playbackRate = rate
            await animation_ready(drawing).finished
            if (ghost !== box) return
            drawn = true
            if (released) await fade_out(box)
        },
        // The page is ready: let the finished signature fade out (does not need to be awaited).
        finish(): Promise<void> {
            released = true
            return drawn && ghost ? fade_out(ghost) : Promise.resolve()
        },
        cancel() { remove() }
    }
}

// Keep the original SVG attached throughout: its drawing timeline and identity
// survive the switch from fixed center positioning back to the header layout.
export function start_signature_intro(): void {
    if (document.documentElement.hasAttribute("data-host-login-gate")) return
    const source = document.getElementById("head_path_logo")
    const host = window as loading_window
    if (!(source instanceof SVGSVGElement) || !document.documentElement.hasAttribute("data-signature-intro") || host.jazu_signature_done) return
    const seconds = (value: string | null): number => value ? parseFloat(value) * (value.endsWith("ms") ? .001 : 1) : 0
    const end = Math.max(0, ...Array.from(source.querySelectorAll("animate,set"), animation =>
        seconds(animation.getAttribute("begin")) + seconds(animation.getAttribute("dur")))) + .05
    source.pauseAnimations()
    source.setCurrentTime(0)
    // Native SMIL clocks stay at zero until window.load in Chromium. Play the
    // existing tags' frames on their original paths while resources are pending.
    const drawing: Animation[] = []
    for (const tag of source.querySelectorAll("animate,set")) {
        const target = tag.parentElement
        if (!target) continue
        const begin = seconds(tag.getAttribute("begin")) * 1000
        const reduced = motion_reduced()
        if (tag.getAttribute("attributeName") === "d") {
            const values = tag.getAttribute("values")?.split(";") ?? []
            const offsets = tag.getAttribute("keyTimes")?.split(";").map(Number)
            const frames = values.map((value, index) => ({ d: `path(${JSON.stringify(value)})`, offset: offsets?.[index] ?? index / Math.max(1, values.length - 1) }))
            if (!frames.length) continue
            drawing.push(target.animate(reduced ? [frames[frames.length - 1]] : frames, { duration: reduced ? 0 : seconds(tag.getAttribute("dur")) * 1000, delay: reduced ? 0 : begin, fill: "forwards" }))
        } else if (tag.getAttribute("attributeName") === "visibility") {
            drawing.push(target.animate([{ visibility: tag.getAttribute("to") ?? "visible" }], { duration: 0, delay: reduced ? 0 : begin, fill: "forwards" }))
        }
    }
    const playback = animation_ready(drawing, end * 1000 + 1500)
    host.jazu_signature_done = playback.finished.then(() => {})
    // Once the native clock is available, freeze its completed drawing and drop
    // the temporary playback effects. The SVG and its animate tags stay intact.
    const settle = async (): Promise<void> => {
        await host.jazu_signature_done
        await new Promise<void>(done => requestAnimationFrame(() => done()))
        source.setCurrentTime(end)
        playback.cancel()
    }
    if (document.readyState === "complete") void settle()
    else window.addEventListener("load", () => { void settle() }, { once: true })
}

async function finish_signature_intro(): Promise<void> {
    const root = document.documentElement
    if (!root.hasAttribute("data-signature-intro")) return
    await (window as loading_window).jazu_signature_done
    const source = document.getElementById("head_path_logo")
    let shrink: Animation | null = null
    if (source?.getClientRects().length && !motion_reduced()) {
        shrink = source.animate([{ transform: "scale(1)" }, { transform: "scale(0)" }], { duration: 280, easing: "ease-in", fill: "forwards" })
        await animation_ready([shrink]).finished
    }
    // The completed shrink keeps the SAME SVG at zero while fixed positioning
    // is removed. Its header entrance starts at zero in the same paint frame.
    delete root.dataset.signatureIntro
    const enter = source?.getClientRects().length && !motion_reduced() ? source.animate([{ transform: "scale(0)" }, { transform: "scale(1)" }], { duration: 300, easing: "cubic-bezier(.22,.8,.2,1)", fill: "both" }) : null
    shrink?.cancel()
    if (enter) { await animation_ready([enter]).finished; enter.cancel() }
}

/** Reveal authenticated chrome without restarting the background's timeline. */
export async function reveal_login_page(): Promise<void> {
    const root = document.documentElement
    root.dataset.signatureIntro = ""
    delete (window as loading_window).jazu_signature_done
    start_signature_intro()
    const incoming = wipe_page("in", 350)
    const chrome = motion_reduced() ? undefined : document.getElementById("head")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: "ease-out", fill: "both" })
    try { await Promise.all([incoming.finished, finish_signature_intro(), chrome ? animation_ready([chrome]).finished : undefined]) }
    finally { incoming.cancel(); chrome?.cancel() }
}

export function capture_skeleton(): void {
    if (document.getElementById("loading_overlay")) return
    const overlay = document.createElement("div")
    overlay.id = "loading_overlay"
    overlay.dataset.started = String(performance.now())
    overlay.setAttribute("aria-hidden", "true")
    const shapes = document.createElement("div")
    shapes.className = "loading_shapes"
    overlay.append(shapes)
    const covered = new Set<Element>()
    const add_box = (box: DOMRect, group?: string): void => {
        if (!box.width || !box.height || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) return
        const placeholder = document.createElement("div")
        placeholder.className = "loading_placeholder"
        if (group) placeholder.dataset.skeletonGroup = group
        Object.assign(placeholder.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, boxSizing: "border-box" })
        shapes.append(placeholder)
    }
    const visible_rects = (element: Element): DOMRect[] => {
        if (element.closest("[hidden]")) return []
        for (let closed = element.closest("details:not([open])"); closed; closed = closed.parentElement?.closest("details:not([open])") ?? null) {
            if (!closed.querySelector(":scope > summary")?.contains(element)) return []
        }
        const boxes = Array.from(element.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0)
        if (boxes.length) return boxes
        // display:contents has no box of its own (notably the head tray).
        if (getComputedStyle(element).display === "contents") return Array.from(element.children).flatMap(visible_rects)
        return []
    }
    for (const side of document.querySelectorAll<HTMLElement>(".desk_side")) {
        covered.add(side)
        if (document.documentElement.hasAttribute("data-spa")) continue
        const bounds = side.getBoundingClientRect(), head = side.querySelector(".desk_side_head")?.getBoundingClientRect()
        if (!head || bounds.width < 1 || bounds.height < 1) continue
        add_box(new DOMRect(bounds.left, bounds.top, bounds.width, head.bottom - bounds.top), "menu-head")
        add_box(new DOMRect(bounds.left, head.bottom, bounds.width, Math.max(0, bounds.bottom - head.bottom)), "menu-body")
    }
    const groups: [string, string, boolean][] = [
        ["window", ".desk_wbox", false],
        ["footer", ".site_foot", false],
        ["hero-items", ".landing_contacts", false],
        ["hero-actions", ".landing_actions", false],
        ["head-tray", "#head_tray", false],
        ["breadcrumbs", "#head_div, #head_path", true],
        ["head-tabs", "#head_tabs", false],
        ["expertise-head", "#expertise .expertise_head", false],
        ["expertise-timeline", "#expertise .expertise_tlhead, #expertise .expertise_tl", true],
        ["expertise-title", "#expertise .expertise_prjhead > .panel_title", false],
        ["expertise-all", "#expertise .expertise_all", false],
        ["expertise-stacks", "#expertise .expertise_stacks", false],
        ["expertise-card", "#expertise .slide_card", false],
        ["expertise-dots", "#expertise .expertise_dots", false]
    ]
    for (const [name, selector, combine] of groups) {
        if (name === "head-tray" && document.documentElement.hasAttribute("data-spa")) continue
        const elements = Array.from(document.querySelectorAll(selector))
        const sets = combine ? [elements] : elements.map(element => [element])
        for (const members of sets) {
            members.forEach(member => covered.add(member))
            const rects = members.flatMap(member => {
                const boxes = visible_rects(member)
                if (name !== "expertise-card") return boxes
                // Cards outside the horizontal scrollport must not create
                // extra placeholders over neighbouring expertise controls.
                const track = member.closest(".expertise_track")?.getBoundingClientRect()
                if (!track) return boxes
                return boxes.map(box => {
                    const left = Math.max(box.left, track.left), top = Math.max(box.top, track.top)
                    const right = Math.min(box.right, track.right), bottom = Math.min(box.bottom, track.bottom)
                    return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top))
                }).filter(box => box.width > 0 && box.height > 0)
            })
            if (!rects.length) continue
            const left = Math.min(...rects.map(rect => rect.left)), top = Math.min(...rects.map(rect => rect.top))
            const right = Math.max(...rects.map(rect => rect.right)), bottom = Math.max(...rects.map(rect => rect.bottom))
            add_box(new DOMRect(left, top, right - left, bottom - top), name)
        }
    }
    // Expertise has explicit section placeholders. Its state/empty messages and
    // scroll controls must not add smaller boxes on top of those sections.
    const expertise = document.getElementById("expertise")
    if (expertise) covered.add(expertise)
    const selector = "h1,h2,h3,p,button,input,textarea,summary,.landing_contact,.landing_btn,#head_path > a,#head_tabs > a,.site_foot_navigation a"
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
        if (element.closest("#head_signature, [hidden]")) continue
        if (document.documentElement.hasAttribute("data-spa") && element.closest("#head_tray")) continue
        let parent: Element | null = element
        while (parent && !covered.has(parent)) parent = parent.parentElement
        if (parent) continue
        // Nested labels are covered by their enclosing control.
        if (element.parentElement?.closest("button,.landing_contact,.landing_btn")) continue
        if (!visible_rects(element).length) continue
        add_box(element.getBoundingClientRect())
    }
    document.body.append(overlay)
}

export function begin_loading(owner: string): void {
    const shared = state()
    shared.revision++
    shared.owners.add(owner)
    document.documentElement.dataset.skeleton = "loading"
    if (owner !== "page") {
        document.documentElement.dataset.backgroundWait = ""
        document.documentElement.classList.remove("theme_ready")
    }
    capture_skeleton()
    busy(true)
}

export async function finish_loading(owner: string): Promise<void> {
    const shared = state()
    shared.owners.delete(owner)
    if (shared.owners.size) return
    const revision = ++shared.revision, root = document.documentElement
    // Suppress entrances for the content the visitor is already looking at.
    for (const article of document.querySelectorAll<HTMLElement>(".article")) {
        const box = article.getBoundingClientRect()
        if (box.bottom > 0 && box.top < innerHeight) article.classList.add("loading_settled", "in", "no_reveal")
    }
    const overlay = document.getElementById("loading_overlay")
    if (owner === "page") {
        root.dataset.skeleton = "revealing"
        const effects = motion_reduced() ? [] : [
            ...Array.from(document.querySelectorAll<HTMLElement>(page_targets), target =>
                target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, fill: "both" })),
            ...(overlay ? [overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "both" })] : [])
        ]
        await animation_ready(effects).finished
        effects.forEach(effect => effect.cancel())
        if (revision !== shared.revision) return
        overlay?.remove()
        delete root.dataset.skeleton
        busy(false)
        return
    }
    await delay(motion_reduced() ? 0 : Math.max(0, 350 - (performance.now() - Number(overlay?.dataset.started ?? 0))))
    if (revision !== shared.revision) return
    // Fade the neutral canvas into the skin's base color before starting WebGL.
    root.dataset.skeleton = "revealing"
    overlay?.classList.add("background_fade")
    const signature_intro = finish_signature_intro()
    const animations: Animation[] = []
    if (!motion_reduced()) {
        for (const target of document.querySelectorAll<HTMLElement>(content_targets)) {
            const rect = target.getBoundingClientRect()
            animations.push(target.animate([
                { maskImage: "linear-gradient(135deg,#000 40%,transparent 60%)", maskSize: "300vw 300vh", maskPosition: `${-2 * innerWidth - rect.left}px ${-2 * innerHeight - rect.top}px` },
                { maskImage: "linear-gradient(135deg,#000 40%,transparent 60%)", maskSize: "300vw 300vh", maskPosition: `${-rect.left}px ${-rect.top}px` }
            ], { duration: 500, fill: "both", easing: "ease-in-out" }))
        }
        const shapes = overlay?.querySelector<HTMLElement>(".loading_shapes")
        if (shapes) animations.push(shapes.animate([
            { maskImage: "linear-gradient(135deg,transparent 40%,#000 60%)", maskSize: "300% 300%", maskPosition: "100% 100%" },
            { maskImage: "linear-gradient(135deg,transparent 40%,#000 60%)", maskSize: "300% 300%", maskPosition: "0% 0%" }
        ], { duration: 500, fill: "both", easing: "ease-in-out" }))
    }
    await Promise.all([delay(motion_reduced() ? 0 : 700), signature_intro])
    if (revision !== shared.revision) { animations.forEach(animation => animation.cancel()); return }
    animations.forEach(animation => animation.cancel())
    overlay?.remove()
    delete root.dataset.skeleton
    delete root.dataset.backgroundWait
    root.classList.add("theme_ready")
    busy(false)
    // Background listeners can initialize renderers; the document is already interactive when they run.
    document.dispatchEvent(new Event("jazu:background-ready"))
}

export function cancel_page_loading(): void {
    const shared = state()
    shared.owners.delete("page")
    shared.revision++
    if (shared.owners.size) return
    document.getElementById("loading_overlay")?.remove()
    delete document.documentElement.dataset.skeleton
    busy(false)
}

// Bound every optional resource: broken fonts/media must not trap a visitor in a
// skeleton. Lazy images, videos and below-the-fold media remain lazy.
export async function wait_resources(scope: ParentNode = document, paint = true, limit = 4000): Promise<void> {
    const pending: Promise<unknown>[] = []
    // Applying a new skin may request a different font only during layout.
    document.documentElement.getBoundingClientRect()
    if (document.fonts) pending.push(document.fonts.ready)
    for (const link of document.querySelectorAll<HTMLLinkElement>('link[data-page-css]')) {
        if (link.sheet || link.media === "print") continue
        pending.push(new Promise<void>(done => {
            link.addEventListener("load", () => done(), { once: true })
            link.addEventListener("error", () => done(), { once: true })
        }))
    }
    for (const image of scope.querySelectorAll<HTMLImageElement>('img:not([loading="lazy"])')) {
        if (image.complete) continue
        const box = image.getBoundingClientRect()
        if (box.bottom < 0 || box.top > innerHeight) continue
        pending.push(new Promise<void>(done => {
            image.addEventListener("load", () => done(), { once: true })
            image.addEventListener("error", () => done(), { once: true })
        }))
    }
    await Promise.race([Promise.allSettled(pending), delay(limit)])
    // Give styles and fonts a layout/paint opportunity before removing the cover.
    // View-transition updates suspend painting until their callback returns.
    // Waiting for animation frames inside that callback would force even a
    // fully cached destination through the slow-loading path.
    if (paint) await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
}

export function boot_css_ready(): Promise<void> {
    return (window as loading_window).jazu_boot_css ?? Promise.resolve()
}

export function wipe_page(direction: "out" | "in", duration = 360): { finished: Promise<unknown>; cancel(): void } {
    if (motion_reduced()) return { finished: Promise.resolve(), cancel() {} }
    const targets = document.querySelectorAll<HTMLElement>(page_targets + (direction === "in" ? ", #loading_overlay" : ""))
    const gradient = direction === "out"
        ? "linear-gradient(135deg, transparent 40%, #000 60%)"
        : "linear-gradient(135deg, #000 40%, transparent 60%)"
    const animations = Array.from(targets).filter(target => target.getClientRects().length).map(target => {
        const rect = target.getBoundingClientRect()
        return target.animate([
            { maskImage: gradient, maskSize: "300vw 300vh", maskPosition: `${-2 * innerWidth - rect.left}px ${-2 * innerHeight - rect.top}px`, maskRepeat: "no-repeat" },
            { maskImage: gradient, maskSize: "300vw 300vh", maskPosition: `${-rect.left}px ${-rect.top}px`, maskRepeat: "no-repeat" }
        ], { duration, easing: "ease-in-out", fill: "both" })
    })
    return animation_ready(animations)
}

// ---- Page shapes: what a page looked like last time, so the next visit can show the right skeleton ----
// Boxes are fractions of the content area (viewport minus the header), keyed by path and orientation.
type shape = [number, number, number, number][]
const SHAPES_KEY = "jazu_page_shapes"
// Layouts reflow at different widths, so a shape is only reused for the same orientation and width class.
const width_class = (): number => [600, 900, 1200, 1600].filter(limit => innerWidth >= limit).length
const shape_key = (path: string): string => `${path.replace(/\/$/, "") || "/"}|${innerWidth > innerHeight ? "l" : "p"}${width_class()}`
const read_shapes = (): Record<string, shape> => {
    // These are optional layout hints, never trusted DOM geometry. Old/corrupt storage must not break inline boot.
    try {
        const raw = localStorage.getItem(SHAPES_KEY) ?? "{}"
        if (raw.length > 128 * 1024) return {}
        const parsed: unknown = JSON.parse(raw)
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
        const result: Record<string, shape> = Object.create(null)
        for (const [key, boxes] of Object.entries(parsed).slice(-40)) {
            const header = key.endsWith("|h")
            if (!Array.isArray(boxes) || boxes.length > (header ? 12 : 40)) continue
            if (!boxes.every(box => Array.isArray(box) && box.length === 4 && box.every(value => typeof value === "number" && Number.isFinite(value)) &&
                box[0] >= -8 && box[0] <= 1 && box[2] > 0 && box[2] <= 8 && box[1] >= 0 && box[1] <= (header ? 32768 : 1) && box[3] > 0 && box[3] <= (header ? 32768 : 1))) continue
            result[key] = boxes as shape
        }
        return result
    } catch { return {} } // Storage is optional; normal rendering records fresh validated hints once ready.
}

export function default_shape(): shape {
    return [[.03, .04, .4, .05], [.03, .14, .9, .04], [.03, .2, .8, .04], [.03, .26, .85, .04], [.03, .32, .6, .04]]
}

export function stored_shape(path: string): shape | undefined {
    return read_shapes()[shape_key(path)]
}

// Called once a page has settled. IntersectionObserver reports each element's rect from the normal rendering step, so recording
// never forces a synchronous layout (the old getBoundingClientRect scan cost 600ms on a heavy desktop page).
const shape_selector = ".desk_wbox,.desk_side,h1,h2,h3,p,button,.landing_btn,.landing_contact,img,.expertise_box,.slide_card"
export function record_shape(path: string): void {
    const root = document.documentElement, main = document.getElementById("main-content")
    if (!main || root.hasAttribute("data-skeleton") || root.hasAttribute("data-spa") || scrollY > 40) return
    const targets = Array.from(main.querySelectorAll(shape_selector)).filter(element => !element.parentElement?.closest(shape_selector)).slice(0, 60)
    const head_targets = Array.from(document.querySelectorAll("#head > *:not(#head_signature):not(#head_skip)"))
    if (!targets.length) return
    const top = document.getElementById("head")?.offsetHeight ?? 0, height = Math.max(1, innerHeight - top)
    const observer = new IntersectionObserver(entries => {
        observer.disconnect()
        const boxes: shape = [], head: shape = []
        for (const { boundingClientRect: box, target } of entries) {
            if (!box.width || !box.height || target.closest("[hidden]")) continue
            if (target.closest("#head")) { if (box.width > 8 && box.top < top) head.push([box.left / innerWidth, box.top, box.width / innerWidth, box.height].map(value => Math.round(value * 1000) / 1000) as shape[number]); continue }
            // Skip slivers, invisible controls and anything in the footer strip: they are not real content blocks.
            if (box.width < 40 || box.height < 16 || box.top > innerHeight - 44 || target.closest(".site_foot")) continue
            const y = box.top - top
            if (y + box.height < 0 || y > height || box.left > innerWidth) continue
            boxes.push([box.left / innerWidth, Math.max(0, y) / height, box.width / innerWidth, Math.min(box.height, height - Math.max(0, y)) / height].map(value => Math.round(value * 1000) / 1000) as shape[number])
        }
        if (!boxes.length || current_shape_path() !== path) return
        try { localStorage.setItem("jazu_head_h", String(top)) } catch {}
        const shapes = read_shapes(), key = shape_key(path)
        delete shapes[key]
        shapes[key] = boxes.slice(0, 40)
        shapes[key + "|h"] = head.slice(0, 12)
        for (const old of Object.keys(shapes).slice(0, Math.max(0, Object.keys(shapes).length - 40))) delete shapes[old]
        try { localStorage.setItem(SHAPES_KEY, JSON.stringify(shapes)) } catch {}
    })
    for (const target of [...targets, ...head_targets]) observer.observe(target)
}
const current_shape_path = (): string => location.pathname

// Content-area skeleton under the live header, so the breadcrumbs stay interactive. Returns its remover.
export function show_shape(boxes: shape): () => void {
    const overlay = document.createElement("div")
    overlay.id = "page_skeleton"
    const side = document.querySelector<HTMLElement>('.desk[data-site-desk] > .desk_side')
    if (side && !matchMedia("(orientation: portrait)").matches && document.getElementById("head_menu")?.hasAttribute("open")) {
        const bounds = side.getBoundingClientRect()
        if (bounds.left < innerWidth / 2) overlay.style.left = `${bounds.right}px`
        else overlay.style.right = `${innerWidth - bounds.left}px`
    }
    overlay.setAttribute("aria-hidden", "true")
    const shapes = document.createElement("div")
    shapes.className = "loading_shapes"
    overlay.append(shapes)
    const width = innerWidth, height = Math.max(1, innerHeight - (document.getElementById("head")?.getBoundingClientRect().height ?? 0))
    for (const [x, y, w, h] of boxes) {
        const item = document.createElement("div")
        item.className = "loading_placeholder"
        Object.assign(item.style, { left: `${x * width}px`, top: `${y * height}px`, width: `${w * width}px`, height: `${h * height}px`, boxSizing: "border-box" })
        shapes.append(item)
    }
    document.body.append(overlay)
    return () => overlay.remove()
}

// Images and videos that are still downloading get the same placeholder pulse as the page skeleton, then fade in.
export function mark_media_loading(scope: ParentNode): void {
    for (const media of scope.querySelectorAll<HTMLImageElement | HTMLVideoElement>("img, video")) {
        const video = media instanceof HTMLVideoElement
        if (video ? media.readyState >= 2 : media.complete) continue
        media.classList.add("media_loading")
        const done = (): void => { media.classList.remove("media_loading"); media.classList.add("media_ready") }
        media.addEventListener(video ? "loadeddata" : "load", done, { once: true })
        media.addEventListener("error", () => media.classList.remove("media_loading"), { once: true })
    }
}

// First-load skeleton. The page is still unstyled here (theme CSS applies later), so measuring it would draw the wrong layout.
// Instead replay the boxes recorded from this page's last styled render; with none recorded (first ever visit), draw no boxes
// rather than misleading ones, and let the signature carry the wait.
export function capture_boot_skeleton(): void {
    if (document.getElementById("loading_overlay")) return
    const overlay = document.createElement("div")
    overlay.id = "loading_overlay"
    overlay.dataset.started = String(performance.now())
    overlay.setAttribute("aria-hidden", "true")
    const shapes = document.createElement("div")
    shapes.className = "loading_shapes"
    overlay.append(shapes)
    const saved = read_shapes(), key = shape_key(location.pathname), boxes = saved[key]
    let top = 44
    try {
        const stored = Number(localStorage.getItem("jazu_head_h"))
        if (Number.isFinite(stored) && stored > 0 && stored <= innerHeight) top = stored
    } catch {} // Blocked storage uses the ordinary header estimate, without delaying readiness.
    const height = Math.max(1, innerHeight - top)
    for (const [x, y, w, h] of saved[key + "|h"] ?? []) {
        const item = document.createElement("div")
        item.className = "loading_placeholder"
        Object.assign(item.style, { left: `${x * innerWidth}px`, top: `${y}px`, width: `${w * innerWidth}px`, height: `${h}px`, boxSizing: "border-box" })
        shapes.append(item)
    }
    for (const [x, y, w, h] of boxes ?? []) {
        const item = document.createElement("div")
        item.className = "loading_placeholder"
        Object.assign(item.style, { left: `${x * innerWidth}px`, top: `${top + y * height}px`, width: `${w * innerWidth}px`, height: `${h * height}px`, boxSizing: "border-box" })
        shapes.append(item)
    }
    document.body.append(overlay)
}
