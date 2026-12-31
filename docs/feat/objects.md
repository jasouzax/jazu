# Projects, events and notes

> Status checklist and technical contract. Overview of all features: [README.md](README.md). Developer entry: [../README.md](../README.md).

- **Code:** `engine/tags/objects.ts`, `src/server/editor/`, `desk/menu/overview.ts`, `desk/menu/projects.ts`, `desk/menu/project_settings.ts`, `engine/tags/desk.tsx`
- **Related guides:** [docs/content/project.md](../content/project.md), [docs/content/event.md](../content/event.md), [docs/content/note.md](../content/note.md)
- **Component numbers** such as `1.4` are stable ids used across the docs (index in [README.md](README.md#component-number-index)).

## Status

- [?] RSS 2.0 and Atom feeds with per-language autodiscovery and private-page exclusion.
- [?] Notes use `<note>`, `/notes` and localized feeds; fixed readers open directly or from Sites with a closable menu in landscape and portrait.

`[x]` implemented and verified, `[ ]` still to do, `~~struck~~` cancelled or superseded. A checked parent needs all its children checked.

- [x] Generate project, event and note pages plus `/projects`, `/notes` listings from roots (1.5–1.7)
- [x] Exclude private projects and slides from generated public resources and pages
- [x] Project `<research>` block renders an Overview menu (nested points, readable paper map, block editor)
- [?] The `print="overview"` research layout prints the Overview map as an IEEE paper from authored public research, with matching-language and private-project isolation.
- [x] Slides act as skill variations inside one carousel position; the footer switches skill in place
- [/] Public Version history loads lazily with merge groups, branch/tag selection and a fixed graph; Files, historical file browsing, private Work history and older-history pagination remain open (1.5).
- [ ] Contributor-only Agent menu (1.5)
- [ ] Repository change scanning (`repo` attribute) applied at build time
- [ ] `/srv/events/{id}` and `/srv/projects/{id}` mounted in the browser filesystem (see [filesystem](filesystem.md))

## Project management priority

Project management is the main development priority, governed by `obj:/work/project` and `cmp:/projects` in [COMPONENTS.md](../../COMPONENTS.md). Keep `/projects/{id}` canonical, including the destination of `{id}.{domain}`. Extend the existing owners below; do not build a separate project application. The following list is mirrored in the feature index and describes incomplete integration rather than replacing component acceptance.

- [/] Integrate project creation, modification and deletion, collaborative outlines and research papers, code tools and private workspaces.
- [?] Show author names and email addresses beneath the outline title and in the paper, keeping attribution separate from access credentials.
- [?] Add the Public/Private tag beneath the title in editor mode, wired to project settings and publication.
- [ ] Give project collaborators authorized CMS Files and Git tools through the existing resource permissions.
- [ ] Serve the editable private project workspace only to authenticated project members through an active Editor node, with no project-specific static artifacts or anonymous route disclosures.
- [ ] Configure Node CI/CD and deployment from the project workspace using existing pipeline services.
- [ ] Manage repository publication and project host destinations from the project workspace using existing routing and ID ownership.

| Capability | Existing implementation | Remaining integration |
|---|---|---|
| Project lifecycle | `src/server/editor/projects.ts` initializes independent codebases; `project_settings.ts` edits metadata, visibility, collaborators and authors, or deletes all translations through private drafts. | Expose the complete lifecycle consistently in public and private project workspaces; preserve code files when deleting authored project content. |
| Outline and paper | `desk/menu/overview.ts`, `shared/research/` and the research print renderer provide editing and paper output. Explicit attribution supports names, emails and `Name <email>` labels without granting membership. | Integrate the paper editor into the private desk. |
| Membership | `shared/resource_access.ts`, `shared/content/project_access.ts`, the editor transport and resource API enforce identity and grants. | CMS codebase commands remain owner-only. Legacy email collaborators, JAZU resource shares and private-page membership require consistent integration without conflating sign-in identities or granting website administration. |
| Visibility | `desk/menu/project_settings.ts` offers public, confidential and private settings. Overview editor mode adds an owner-only Public/Private title control. Changes apply across translations through drafts and Publish. | Keep the control available when integrating the private desk. |
| Private pages | `cloud/router/project_private.ts` requests authenticated Editor rendering after a static 404; `src/server/editor/project_view.ts` renders a private read-only paper. Managed projects use current resource read/passkey grants and only their authoritative node, without a website-owner bypass. | Return the authorized editable workspace, retain non-disclosure when offline or forbidden, and verify all static and routing surfaces when visibility changes. |
| Files and Git | CMS Files mounts, native project Git operations and Versions exist; catalog-managed project shares provide separate scoped file access. | Unify authorized collaborator access to the CMS repository tools without granting full host control or bypassing catalog-managed permissions. |
| CI/CD and deployment | `shared/content/pipeline.ts` and `src/server/pipeline/` own XML-defined Node pipelines; repository hooks already trigger them. | Provide project-scoped setup, status and deployment controls. Research or file write permission alone must not grant arbitrary host execution or deployment. |
| Repository and domains | `cloud/repo/`, `src/server/repo/`, `cloud/router/host.ts` and `shared/content/ids.ts` own clone/push, public redirects and ID validation. | Add publication controls and consistent allocation of project/work/demo IDs; keep private IDs out of public host and repository metadata. |

Delivery order follows the access boundary: align membership and private workspace routing first, then author attribution and the visibility control, then collaborator Files/Versions, followed by pipeline/deployment and repository/host publication controls. Each change must retain static public browsing with the Editor offline. A previously public project may be removed from new output, but previously downloaded copies cannot be recalled.

Reuse the [editor workflow](../src/editor.md), [resource permission model](../src/resource-access.md) and [pipeline storage guide](../src/server/pipeline.md). Relevant existing regressions include `tests/src/server/editor/project_settings.test.ts`, `tests/cloud/router/project_private.test.ts`, `tests/engine/tags/project_authors.test.ts` and the project settings, CMS projects and Overview browser suites. Those suites cover individual foundations; they are not proof of the complete integrated scope. Integration must also exercise a second authorized identity, a stranger, sign-out, Editor unavailability, stale revisions, translations and public-to-private artifact removal.

## Contract

*This is the target contract; a described capability is not a claim that it has shipped. The status list above is authoritative.*

## 1.5 Project `<project>`

**Objective.** Make each project one place that holds its description, its files and history, and its workspace, and let it appear in the expertise automatically in as many skill versions as the owner wants.

**Solution.** A project is a **generator**: from one element the engine produces the project page at `/projects/{id}` (the path is fixed by the type, so only `id` is given), its desk, and its expertise entries. The desk acts as the project's workspace. `repo="~/repo/linux_remake"` assigns the project's repository on the owner's private server (the codebase itself lives there with many repositories); the engine also scans that repository for changes and applies them, unless the project is private. In the virtual filesystem the repository is `/srv/projects/{id}`.

Generated desk menu tabs:

- **Files** - the repository tree. A hard-coded snapshot is rendered as a failsafe if JavaScript fails; at runtime the tab reads the newest data from the server so it is never stale, and it fails (keeping the snapshot with a notice) when the server is down.
- **Version** - the commit and branch timeline; same snapshot and live behavior.
- **Agent** - the agents' conversation for the project; visible only to a signed-in contributor. Likewise, files are editable and programs executable only for a signed-in contributor; everyone else gets a read-only view with in-memory changes.
- the project's description and any windows it declares.

The engine also generates `/projects` (a desk listing every project, a map of them, featured projects as cards).

**Interface.** `<project id name date icon featured role sub short note repo private skill stack>`:

| Attribute | Meaning |
|---|---|
| `id` | Identity; the page is `/projects/{id}`, the repository `/srv/projects/{id}` |
| `name`, `date`, `icon`, `role`, `sub`, `short`, `note` | Display and timeline data |
| `featured` | `bool`; included in the expertise slideshow when no skill is focused |
| `repo` | Repository location on the private server, e.g. `~/repo/linux_remake` |
| `private` | `bool`; when `true` the project is excluded from rendering, watching and generation |
| `skill`, `stack` | `list`; extra skills and stacks for the timeline (slides add their own) |

Children:

- `<slide media alt description skill stack hashtags tags featured private>` - one version of the project for the expertise slideshow (1.3). `media` is the picture, video or diagram; `alt` its alternative text; `description` the explanation (an attribute, or the element's text); `skill` is a `list`, so one slide can serve several skills; `stack` its tools; `hashtags` and `tags` its labels; `featured` makes it the project's default version; `private="true"` excludes it. A slide may contain `<action icon text link primary>` children.
- `<menu>` and `<window>` extend the generated desk.

## 1.6 Event `<event>`

**Objective.** Represent a period or moment of experience, education, certification or competition with its own explanation and sub-events.

**Solution.** An event is a **generator**: one element produces its page at `/events/{id}`, a timeline entry for the expertise, and entries in print modes that list experience or education (1.13). Its desk has only a menu and a main window: the menu lists the event's sub-events as a tree; the main window explains the selected one. Its resources are `/srv/events/{id}` in the virtual filesystem.

**Interface.** `<event id name sub date icon type skill stack featured info note image>` with child `<event>` for sub-events. `type` is `education`, `experience`, `certification`, `competition` or `other`.

## 1.7 Note `<note>`

**Objective.** Let the owner publish technical writing that visitors can read and also run, edit and experiment with.

**Solution.** A note is a **generator**: one element produces the page `/notes/{id}` and its `<desk auto="true">`; its files are `/srv/notes/{id}`. Windows whose source is known at build time are pre-rendered into the HTML (markdown as HTML, code as `<pre>`), so search engines and no-JavaScript readers get the article, while JavaScript turns them into live windows. Visitors may edit any window or run any program, but `/srv` is shared and read-only, so edits vanish on refresh; they can copy files to `/home/user`. `/notes` is generated as a desk listing posts. Nested notes generate sibling-relative collection routes and are not part of expertise. Scenes reuse the shared desktop as a fixed reader and deterministic media player; see the [note guide](../content/note.md#scenes-and-video) for publication and export limits.

**Interface.** `<note id name date icon info lang print private noindex>` with children `<menu>`, `<window>` (the desk's starting condition), `<note>` and `<scene>`. Relative paths in windows (`path="intro.md"`) are resolved from the note's XML file and published as `/srv/notes/{id}/intro.md`.
