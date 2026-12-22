/* Announces a sound cue for actions that no DOM event describes. desk/site/sfx.ts plays it. */
export function sfx(cue: string): void {
    globalThis.document?.dispatchEvent(new CustomEvent("jazu:sfx", { detail: cue }))
}

export function sfx_error(message: string): Error {
    sfx("error")
    return new Error(message)
}
