/** Shared command ownership contract for program publication and kernel registration.
 * Replacement metadata names the displaced image; registration order grants no priority.
 */
export type Program_Commands = { id: string, commands: string[], replaces?: Record<string, string> }

function replacement(image: Program_Commands, name: string): string | undefined {
    return image.replaces && Object.hasOwn(image.replaces, name) ? image.replaces[name] : undefined
}

export function command_owners<T extends Program_Commands>(images: readonly T[], require_targets = false): Map<string, T> {
    const ids = new Map<string, T>(), candidates = new Map<string, T[]>()
    for (const image of images) {
        if (!image.id || ids.has(image.id)) throw new Error(`Duplicate or empty program id: ${image.id}`)
        ids.set(image.id, image)
        const seen = new Set<string>()
        for (const name of image.commands) {
            if (!name || /[\s/\\\0]/.test(name) || [".", "..", "__proto__", "constructor", "prototype"].includes(name) || seen.has(name)) throw new Error(`Invalid or duplicate command in ${image.id}: ${name}`)
            seen.add(name)
            candidates.set(name, [...candidates.get(name) ?? [], image])
        }
        for (const [name, target] of Object.entries(image.replaces ?? {})) {
            if (!seen.has(name) || !target || target === image.id) throw new Error(`Invalid command replacement in ${image.id}: ${name}`)
        }
    }
    const result = new Map<string, T>()
    for (const [name, owners] of candidates) {
        if (require_targets) for (const owner of owners) {
            const target = replacement(owner, name)
            if (target && !ids.get(target)?.commands.includes(name)) throw new Error(`Missing replacement target for ${owner.id}/${name}: ${target}`)
        }
        for (const owner of owners) {
            const visited = new Set<T>()
            for (let next: T | undefined = owner; next; next = owners.find(item => item.id === replacement(next!, name))) {
                if (visited.has(next)) throw new Error(`Cyclic command replacement: ${name}`)
                visited.add(next)
            }
        }
        const winners = owners.filter(owner => !owners.some(other => replacement(other, name) === owner.id))
        if (winners.length !== 1) throw new Error(`Conflicting command ${name}: ${owners.map(owner => owner.id).join(", ")}`)
        result.set(name, winners[0])
    }
    return result
}
