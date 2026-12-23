/** Who is named under a research title. Public output never carries a private email address: the only
 * addresses shown are account names on the site's own domain, such as JAZU's `name@example.com`. */
const list = (value: string | undefined) => (value ?? "").split(",").map(item => item.trim()).filter(Boolean)

/** A username, or an account on the site's domain or one of its subdomains. */
export function public_author(value: string, domain: string): boolean {
    if (!value.includes("@")) return true
    const parts = /^[^\s@<>]+@([^\s@<>]+)$/.exec(value)
    return !!parts && !!domain && (parts[1].toLowerCase() === domain || parts[1].toLowerCase().endsWith(`.${domain}`))
}
/** Authored `authors`, or else the collaborators who sign in with a site account. */
export function public_authors(attrs: Record<string, string>, domain: string): string[] {
    const named = list(attrs.authors)
    return [...new Set((named.length ? named : list(attrs.collaborators).filter(item => item.includes("@"))).filter(item => public_author(item, domain)))]
}
