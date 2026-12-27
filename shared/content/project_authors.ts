/** Explicit paper attribution is display metadata, never an access grant. External contact addresses
 * are displayed only when explicitly authored; collaborator credentials retain their private fallback. */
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
