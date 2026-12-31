/** Shared public attribution and email membership contracts. Authentication transports supply provider proof;
 * labels alone never grant access, and legacy private collaborator addresses retain their disclosure boundary. */
const list = (value: string | undefined) => (value ?? "").split(",").map(item => item.trim()).filter(Boolean)

/** A username, or an account on the site's domain or one of its subdomains. */
export function public_author(value: string, domain: string): boolean {
    if (!value.includes("@")) return true
    const parts = /^[^\s@<>]+@([^\s@<>]+)$/.exec(value)
    return !!parts && !!domain && (parts[1].toLowerCase() === domain || parts[1].toLowerCase().endsWith(`.${domain}`))
}
/** Names, emails and `Name <email>` labels. Commas delimit authors in XML. */
export function valid_project_author(value: string): boolean {
    if (!value.trim() || value.length > 256 || /[\x00-\x1f\x7f,]/.test(value)) return false
    const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/
    if (value.includes("<") || value.includes(">")) {
        const named = /^([^<>@]+) <([^<>]+)>$/.exec(value)
        return !!named && !!named[1].trim() && email.test(named[2])
    }
    return !value.includes("@") || email.test(value)
}
/** Explicitly authored public attribution, or the existing site-account collaborator fallback. */
export function public_authors(attrs: Record<string, string>, domain: string): string[] {
    const named = list(attrs.authors)
    return [...new Set(named.length ? named.filter(valid_project_author) : list(attrs.collaborators).filter(item => item.includes("@") && public_author(item, domain)))]
}


/** Published author membership. Identity aliases do not change authentication subjects. */
export type Content_Member = { email: string, name?: string, write: boolean, admin?: boolean }
export const author_address = (email: string): string => email.trim().toLowerCase().replace(/@localhost$/, "@jasouza.localhost")
export function content_members(attrs: Record<string, string>, administrator: { email: string, name?: string }): Content_Member[] {
    const admin = author_address(attrs.admin || administrator.email)
    if (admin && !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(admin)) throw new Error("Invalid administrator address")
    const names = new Map<string, string>()
    for (const value of list(attrs.authors)) {
        const named = /^(.+) <([^<>]+)>$/.exec(value)
        if (named) names.set(author_address(named[2]), named[1])
    }
    let grants: Record<string, string> = {}
    if (attrs.members !== undefined) {
        const value: unknown = JSON.parse(attrs.members)
        if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length > 100) throw new Error("Invalid author membership")
        for (const [email, rights] of Object.entries(value)) {
            if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email) || author_address(email) !== email || !["r", "rw"].includes(String(rights))) throw new Error("Invalid author membership")
        }
        grants = value as Record<string, string>
    } else for (const email of list(attrs.collaborators)) grants[author_address(email)] = "rw"
    const result: Content_Member[] = admin ? [{ email: admin, name: names.get(admin) || (admin === author_address(administrator.email) ? administrator.name : undefined), write: true, admin: true }] : []
    for (const [email, rights] of Object.entries(grants)) if (email !== admin) result.push({ email, name: names.get(email), write: rights === "rw" })
    return result
}
export function content_authors(attrs: Record<string, string>, administrator: { email: string, name?: string }): string[] {
    const members = content_members(attrs, administrator)
    const label = (member: Content_Member) => member.name && member.name !== member.email ? `${member.name} <${member.email}>` : member.email
    if (attrs.members !== undefined) return members.map(label)
    if (!members[0]?.admin) return public_authors(attrs, administrator.email.split("@")[1] || "")
    return [label(members[0]), ...public_authors(attrs, administrator.email.split("@")[1] || "").filter(value => !value.includes(members[0].email))]
}
/** Explicit membership is public attribution; old private collaborator addresses stay private until migrated. */
export function published_members(attrs: Record<string, string>, administrator: { email: string, name?: string }): Content_Member[] {
    const members = content_members(attrs, administrator)
    if (attrs.members !== undefined) return members
    const labels = content_authors(attrs, administrator)
    const emails = new Set(labels.map(value => author_address(/<([^<>]+)>$/.exec(value)?.[1] || value)).filter(value => value.includes("@")))
    const result = members.filter(member => member.admin || emails.has(member.email))
    for (const email of emails) if (!result.some(member => member.email === email)) {
        const value = labels.find(label => label.includes(email)), named = value && /^(.+) <[^<>]+>$/.exec(value)
        result.push({ email, name: named ? named[1] : undefined, write: false })
    }
    return result
}
export function member_access(attrs: Record<string, string>, viewer: { email: string, account: boolean }, domain: string, write = false): boolean {
    const email = author_address(viewer.email)
    const local = email.endsWith("@jasouza.localhost")
    if (local ? !viewer.account : public_author(email, domain) !== viewer.account) return false
    if (attrs.members !== undefined) {
        const members = content_members(attrs, { email: attrs.admin || "" })
        return members.some(member => member.email === email && (!write || member.write))
    }
    return list(attrs.collaborators).some(value => author_address(value) === email)
}
