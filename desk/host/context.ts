/*
 * The browser and automation behind an auto-javascript or auto-site window.
 *
 * Entities
 *   agent_for        the Host Computer's automation or the personal server's (the rule is in ./agent.ts)
 *   native_profile   whether a site opens as a native browser view in the desktop, and in which browser profile
 * Responsibilities
 *   Inside the Electron desktop every computer can browse: the Host Computer in the desktop's own profile, every other computer in a profile of its own,
 *   so signing in on one computer never signs in on another. A virtual computer whose router has no internet cannot.
 *   The personal server's computers keep the browser of the personal server.
 */
import { owner_link, owner_windows } from "../server/owner.ts"
import { compute_is_real, selected_compute } from "../menu/computes.ts"
import { virtual_network } from "../menu/computes/network.ts"
import { compute_of, pick_agent, type Agent_Context } from "./agent.ts"
import { profile_of, views_ready } from "./views.ts"

export function agent_for(item: { path: string }): Agent_Context | null {
    return pick_agent(item, { selected: selected_compute, owner: () => { const link = owner_link(); return link ? { link, windows: owner_windows } : null } })
}

export type Native_Profile = { profile: string | undefined }
// null: this computer does not browse natively (not in the desktop, a personal server, or no internet)
export function native_profile_of(compute: string): Native_Profile | null {
    if (!views_ready()) return null
    if (compute === "personal-server" || compute.startsWith("server-")) return null
    if (!compute_is_real(compute) && !virtual_network.internet(compute)) return null
    return { profile: profile_of(compute) }
}
export function native_profile_for(item: { path: string }): Native_Profile | null {
    return native_profile_of(compute_of(item, selected_compute))
}
