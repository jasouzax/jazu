/** Separate lazy bundle: read-only Git traversal supports loose and packed objects. */
import { log, type FsClient } from "isomorphic-git"
export * as git from "isomorphic-git"
import type { History_Commit } from "../../../shared/repo/history.ts"

export async function read_local_history(fs: FsClient, dir: string): Promise<History_Commit[]> {
    const commits = (await log({ fs, dir, depth: 100 })).map(({ oid, commit }) => ({
        id: oid, parents: commit.parent, timestamp: commit.committer.timestamp,
        subject: commit.message.split(/\r?\n/, 1)[0].trim(), author: { name: commit.author.name, email: commit.author.email },
    }))
    // Dates can be out of order; children must still precede their parents.
    const by_id = new Map(commits.map(commit => [commit.id, commit])), incoming = new Map(commits.map(commit => [commit.id, 0]))
    for (const commit of commits) for (const parent of commit.parents) if (by_id.has(parent)) incoming.set(parent, incoming.get(parent)! + 1)
    const result: History_Commit[] = [], ready = commits.filter(commit => incoming.get(commit.id) === 0)
    while (ready.length) {
        ready.sort((a, b) => b.timestamp - a.timestamp)
        const next = ready.shift()!; result.push(next)
        for (const parent of next.parents) if (by_id.has(parent)) {
            const count = incoming.get(parent)! - 1; incoming.set(parent, count)
            if (!count) ready.push(by_id.get(parent)!)
        }
    }
    if (result.length !== commits.length) throw new Error("Invalid repository history")
    return result
}
