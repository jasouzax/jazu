/** Who may open a private project. An address on the site's own domain names a JAZU account and matches
 * only a JAZU sign-in; any other address matches only a Google sign-in. Neither proves ownership of the other. */
import { public_author } from "./project_authors.ts"

export type Project_Viewer = { email: string, account: boolean }

export function project_member(collaborators: string | undefined, viewer: Project_Viewer, domain: string): boolean {
    const email = viewer.email.trim().toLowerCase()
    if (!email.includes("@")) return false
    return (collaborators ?? "").split(",").some(item => item.trim().toLowerCase() === email) && public_author(email, domain) === viewer.account
}
