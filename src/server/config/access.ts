/* The authored catalog narrows every local repository publication, even in hook children. */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { validate_node_access, type Project_Share } from "../../../shared/node_access.ts"
export function configured_projects(root: string, id?: string): Record<string, Project_Share> {
    const file = join(root, "config.json")
    if (!existsSync(file)) return {}
    const config = JSON.parse(readFileSync(file, "utf8")),
        projects: Record<string, Project_Share> = {}
    for (const node of config.servers ?? []) {
        if ((id !== undefined && node.id !== id) || node.access === undefined) continue
        validate_node_access(node.access)
        for (const [project, share] of Object.entries<Project_Share>(node.access.projects ?? {})) {
            if (Object.hasOwn(projects, project)) throw Error("Project shares must have unique ids")
            projects[project] = share
        }
    }
    return projects
}
