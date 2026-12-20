/* Resource membership is independent of website administration and authentication providers. */
export type Rights = { read: boolean; write: boolean; execute: boolean }
export type Resource_Access = { owners?: string[]; members?: Record<string, string> }
export type Resource_Actor = { subject: string; account?: string }
export const no_rights: Rights = { read: false, write: false, execute: false }
export const full_rights: Rights = { read: true, write: true, execute: true }
export const account_address = (value: unknown): value is string =>
    typeof value === "string" &&
    value.length <= 254 &&
    /^[a-z0-9][a-z0-9._-]{0,63}@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(value) &&
    !value.includes("..")
export const resource_principal = (value: unknown): value is string =>
    account_address(value) || (typeof value === "string" && /^[A-Za-z0-9:_-]{1,255}$/.test(value))
export const explicit_access = (access: Resource_Access) => access.owners !== undefined || access.members !== undefined
export function validate_resource_access(value: Resource_Access): void {
    if (
        value.owners !== undefined &&
        (!Array.isArray(value.owners) ||
            value.owners.length > 32 ||
            value.owners.some((id) => !resource_principal(id)) ||
            new Set(value.owners).size !== value.owners.length)
    )
        throw Error("Resource owners must be distinct account addresses or immutable subjects")
    if (
        value.members !== undefined &&
        (!value.members ||
            typeof value.members !== "object" ||
            Array.isArray(value.members) ||
            Object.keys(value.members).length > 128 ||
            Object.entries(value.members).some(
                ([id, rights]) => !resource_principal(id) || typeof rights !== "string" || !/^(?:r?w?x?)$/.test(rights)
            ))
    )
        throw Error(
            "Members must map account addresses or immutable subjects to rights: r, w, x (or combinations in rwx order)"
        )
}
export function is_resource_owner(access: Resource_Access, actor: Resource_Actor | null): boolean {
    return !!actor && (access.owners ?? []).some((id) => id === actor.subject || id === actor.account)
}
export function resource_rights(access: Resource_Access, actor: Resource_Actor | null): Rights {
    if (!actor) return { ...no_rights }
    if (is_resource_owner(access, actor)) return { ...full_rights }
    const members = access.members ?? {}
    const grants = [actor.subject, actor.account]
        .filter((id): id is string => !!id)
        .map((id) => (Object.hasOwn(members, id) ? members[id] : ""))
        .join("")
    return { read: grants.includes("r"), write: grants.includes("w"), execute: grants.includes("x") }
}
export const all_rights = (rights: Rights) => rights.read && rights.write && rights.execute
export function filesystem_allowed(rights: Pick<Rights, "read" | "write">, op: string): boolean {
    return ["stat", "list", "read"].includes(op)
        ? rights.read
        : ["write", "mkdir", "remove", "rename", "copy"].includes(op) && rights.write && (op !== "copy" || rights.read)
}
