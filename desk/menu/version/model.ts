/** Merge nesting and immutable DAG coordinates for the bounded repository snapshot. */
import type { History_Commit, History_Ref } from "../../../shared/repo/history.ts"
import type { Map_Graph } from "../map/model.ts"

export type Commit_Entry = { commit: History_Commit, children: Commit_Entry[] }

export function history_tree(commits: History_Commit[]): Commit_Entry[] {
    const by_id = new Map(commits.map(commit => [commit.id, commit]))
    const ancestry = new Map<string, Set<string>>()
    const ancestors = (id: string): Set<string> => {
        if (ancestry.has(id)) return ancestry.get(id)!
        const found = new Set<string>(), pending = [id]
        while (pending.length) {
            const next = pending.pop()!
            if (found.has(next)) continue
            found.add(next)
            pending.push(...(by_id.get(next)?.parents ?? []))
        }
        ancestry.set(id, found)
        return found
    }
    const parents = new Map<string, string>()
    for (const merge of [...commits].reverse()) {
        if (merge.parents.length < 2) continue
        const main = ancestors(merge.parents[0])
        for (const branch of merge.parents.slice(1)) {
            const branch_ancestors = ancestors(branch)
            if (branch_ancestors.has(merge.id)) continue
            for (const id of branch_ancestors) {
                if (!by_id.has(id) || main.has(id) || id === merge.id || parents.has(id)) continue
                parents.set(id, merge.id)
            }
        }
    }
    const entries = new Map(commits.map(commit => [commit.id, { commit, children: [] as Commit_Entry[] }]))
    const roots: Commit_Entry[] = []
    for (const commit of commits) {
        const entry = entries.get(commit.id)!, parent = parents.get(commit.id)
        if (parent && entries.has(parent)) entries.get(parent)!.children.push(entry)
        else roots.push(entry)
    }
    return roots
}

export function history_graph(commits: History_Commit[], refs: History_Ref[], base: string): Map_Graph {
    const labels = new Map<string, string[]>()
    for (const ref of refs) {
        const id = ref.commit ?? ref.hash
        labels.set(id, [...(labels.get(id) ?? []), ref.name.replace(/^refs\/(?:heads|tags)\//, "")])
    }
    const lanes = new Map<string, number>()
    const included = new Set(commits.map(commit => commit.id))
    const nodes = commits.map((commit, index) => {
        const free_lane = () => { const used = new Set(lanes.values()); let lane = 0; while (used.has(lane)) lane++; return lane }
        const lane = lanes.get(commit.id) ?? free_lane()
        lanes.delete(commit.id)
        // Only pending ancestors reserve lanes. Finished branches release their lane
        // for the next merge instead of pushing every later branch farther right.
        commit.parents.forEach((id, parent) => {
            if (!included.has(id) || lanes.has(id)) return
            lanes.set(id, parent === 0 && ![...lanes.values()].includes(lane) ? lane : free_lane())
        })
        const url = new URL(base)
        url.searchParams.set("ref", commit.id)
        return { id: commit.id, name: commit.subject, info: (labels.get(commit.id) ?? []).join(", "), link: url.href, x: 40 + lane * 360, y: 40 + index * 160, commit: { hash: commit.id, timestamp: commit.timestamp, merge: commit.parents.length > 1 } }
    })
    return { nodes, edges: commits.flatMap(commit => commit.parents.filter(id => included.has(id)).map(to => ({ from: commit.id, to }))) }
}
