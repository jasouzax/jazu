/* The agent behind an auto-javascript or auto-site window: the Host Computer's, or the personal server's (see ./agent.ts for the rule). */
import { owner_link, owner_windows } from "../server/owner.ts"
import { selected_compute } from "../menu/computes.ts"
import { pick_agent, type Agent_Context } from "./agent.ts"

export function agent_for(item: { path: string }): Agent_Context | null {
    return pick_agent(item, { selected: selected_compute, owner: () => { const link = owner_link(); return link ? { link, windows: owner_windows } : null } })
}
