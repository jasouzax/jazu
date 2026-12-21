/** Private payloads stay in memory and never enter the public SPA caches. */
export let draft_payload: ((url: URL) => Promise<unknown | null>) | undefined
export let draft_epoch = 0
export function set_draft_payload(provider?: typeof draft_payload): void { draft_payload = provider; draft_epoch++ }
