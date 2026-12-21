/** Versions for the repository selected in Files; authenticated CMS projects also expose native Git operations. */
import { selected_directory } from '../fs/opfs.ts'
import { active_compute } from './computes.ts'
import { text, new_window, focus_window } from '../index.ts'
import { open_source } from '../window/index.ts'
import { mount_options, option_button } from './options.ts'
import { commit_entry, map_markup } from './version.ts'
import { history_tree } from './version/model.ts'
import { local_history } from './version/local.ts'
import { version_icon } from './version/icon.ts'
import { selected_project } from './projects.ts'
import { project_version_tools } from './version/project.ts'
import type { Project_Workspace } from '../../shared/content/editor.ts'

export function init_repository(desk: HTMLElement): () => void {
    const abort = new AbortController(), signal = abort.signal, side = desk.querySelector('.desk_side')!, tabs = side.querySelector('.desk_side_tabs_ul')!
    const li = document.createElement('li'), toggle = document.createElement('details'), summary = document.createElement('summary'), panel = document.createElement('div')
    toggle.className = 'desk_side_tabs_drop'; toggle.name = 'desk_side_tab'; toggle.dataset.path = 'desk:versions'
    summary.append(version_icon(), document.createTextNode(text('site_versions'))); toggle.append(summary); li.append(toggle); li.hidden = true; tabs.append(li)
    panel.className = 'desk_side_page'; panel.dataset.path = 'desk:versions'; panel.dataset.menuName = 'Versions'; panel.hidden = true; side.append(panel)
    const entries = document.createElement('div'), status = document.createElement('p'), tools = document.createElement('nav')
    entries.className = 'version_entries'; status.className = 'version_status'; status.setAttribute('role', 'status'); panel.append(entries)
    let revision = 0, context = ''
    const load = async () => {
        if (!toggle.open || project_tools.busy()) return
        const mine = ++revision, directory = selected_directory() || '/', compute = active_compute().id, next = `${compute}:${directory}`
        if (context !== next) { entries.replaceChildren(); panel.querySelector(':scope > .desk_map')?.remove(); context = next }
        status.textContent = text('version_loading')
        try {
            const project = selected_project(directory, compute)
            const workspace: Project_Workspace | undefined = project ? await project.command({ action: 'read', target: 'project', project: project.workspace.project, path: `/projects/${project.workspace.project}`, lang: document.documentElement.lang }) : undefined
            const commits = workspace ? workspace.commits : await local_history(directory)
            if (signal.aborted || revision !== mine || compute !== active_compute().id || directory !== (selected_directory() || '/')) return
            project_tools.update(workspace)
            const labels = new Map<string, string[]>()
            if (workspace && workspace.commits[0]) labels.set(workspace.commits[0].id, [workspace.branch])
            entries.replaceChildren(...history_tree(commits).map(item => commit_entry(item, labels)))
            panel.querySelector(':scope > .desk_map')?.remove()
            const map = map_markup(commits, [], location.href); map.dataset.mapKind = 'versions'; entries.after(map)
            status.textContent = commits.length ? `${commits.length} ${text('version_commits')}` : text('version_empty')
        } catch {
            project_tools.update()
            if (!signal.aborted && revision === mine) status.textContent = text('version_unavailable')
        }
    }
    const project_tools = project_version_tools(panel, load, signal)
    const run = () => { void load() }
    const refresh = option_button(text('folder_refresh'), 'refresh', run)
    const open = option_button(text('site_open_repository'), 'folder_new', () => { const item = new_window(); if (item) { focus_window(item); void open_source(item, `file://${selected_directory() || '/'}`) } })
    tools.append(refresh, open, status); const release = mount_options(panel, tools)
    panel.addEventListener('click', event => {
        const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#version-commit-"]')
        if (!link) return
        const target = panel.querySelector<HTMLElement>(`[id="${link.hash.slice(1)}"]`)
        if (!target) return
        event.preventDefault(); event.stopPropagation()
        for (let node: HTMLElement | null = target; node && node !== panel; node = node.parentElement) if (node instanceof HTMLDetailsElement) node.open = true
        target.querySelector('details')!.open = true; target.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }, { signal })
    toggle.addEventListener('toggle', run, { signal })
    for (const name of ['jazu:files:selection', 'jazu:compute-selected', 'jazu:fs:changed']) document.addEventListener(name, run, { signal })
    return () => { revision++; abort.abort(); release(); li.remove(); panel.remove() }
}
