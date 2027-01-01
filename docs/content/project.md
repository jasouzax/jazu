# `<project>`, `<slide>`, `<research>`, `<pipeline>`

Named pipeline hooks use `<pipeline branch="staging" hook="publish">`. An owner can POST to `/api/_/projects/{id}/publish` with the normal same-origin CSRF headers (`x-jazu-work: 1`, `x-jazu-csrf`). No request body or caller-selected command is used. The Worker checks the live D1 session, signs the internal request and adds Access credentials. The server queues each matching branch's exact current commit and returns 202 with job IDs. Unknown hooks return 404; unsigned or replayed origin requests are rejected. External webhook providers need a separate credential/signature adapter.

One project = one place for its description, files, history and workspace, appearing in expertise in as many skill versions as you want. Back to [content guide](README.md).

```xml
<project id="example" name="Example" date="Jan 2026" featured="true" website="https://example.com">
    <slide skill="web-app" info="Interface and design work." stack="vue, vuetify" media="/media/example.png" alt="Screenshot"/>
    <slide skill="cloud" info="Backend and database work." stack="firebase"/>
</project>
```

A project is a **generator**: from one element the engine produces `/projects/{id}` (path is fixed by the type), its desk, and its expertise entries. `/projects` (a listing desk with featured cards) is generated too.

The owner's **New page** action under Projects opens a dedicated project form. It writes a project with an empty `<research/>` and initializes an independent Git codebase, without Hero/Expertise sections. **Open repository files**, **Run project** and Versions connect the codebase to the active Host Computer or the Shared Computer's `/srv/projects/{id}` mount. See the [CMS workflow and storage rules](../src/editor.md).

## `<project>` attributes

Required: `id`, `name`, `date`. IDs are unreserved lowercase DNS labels of 1–63 characters, with no underscores, edge hyphens, `xn--` prefix, version-like service names, `-demo` or `-server` suffix.

| Attribute | Meaning |
|---|---|
| `id` | Identity; page `/projects/{id}`, bare repository `{repos_dir}/{id}.git` on the personal server, static clone URL `/projects/{id}.git`, subdomain redirect `{id}.{domain}` |
| `name` | Full title. `short` is used where space is tight |
| `short`, `sub`, `note`, `role`, `rank` | Display, timeline data and ordering (`rank` higher = earlier) |
| `date`, `icon` | See [value types](README.md#2-value-types) |
| `featured` | `bool`; included in the slideshow when no skill is focused. Its `featured="true"` slide (or first public slide) is used |
| `private` | `bool`; excludes the project from static rendering, watching and generation. Git reads require an authorized token. |
| `confidential` | `bool`; page remains public, anonymous Git/fallback sources are withheld and code windows are not published. The virtual project folder is visible but has no readable backing store, including for virtual root. |
| `collaborators` | Comma-separated emails. Existing Git tokens bind an optional `email` in private server configuration; listed projects restrict token access to those emails or an owner. |
| `authors` | Comma-separated names, emails or `Name &lt;email&gt;` labels for paper attribution. The Overview membership editor resolves stored profile names and synchronizes these labels. Labels alone grant no access. Legacy fallback keeps external sign-in emails private until explicitly migrated. |
| `admin`, `members` | Permanent first administrator email and ordered JSON email-to-`r`/`rw` grants, maintained through Overview author chips. Membership changes apply across translations. See [authorization](../src/editor.md#overview-membership-and-windows). |
| `repo` | Ordered `type:value` sources (`git`, `npm`, `pypi`, `docker`, `deb`, `rpm`); a bare URL remains Git. The first Git source is synchronized by the personal server: `github.com/org/repo`, `https://host/org/repo.git`, `ssh://git@host/org/repo.git`, or `git@host:org/repo.git`. Hostname/path expands to HTTPS. Credentials and local paths belong in the server’s private Git/server configuration. The attribute and pipeline commands are excluded from generated page payloads |
| `website`, `source`, `paper`, `event` | Action buttons: *View Website / Source Code / Paper / Event*. They stay visible while slide content crossfades |
| `lang` | Language of this root; keep translations in the same file |
| `print` | Optional named print mode for the page, e.g. `book`. The Overview menu is printed by the layout that declares `print="overview"` (see [research papers](print.md#research-papers)). |
| `image`, `keywords`, `canonical`, `robots`, `lastmod`, `cover`, `noindex` | SEO overrides |

**Not allowed on `<project>`:** `skill`, `info`, `stack` and `featured_stack` (put them on slides). Unknown attributes are errors.

Children: `<slide>`, `<menu>`, `<window>`, `<action>`, `<research>`, `<pipeline>`. Multiple pipelines are allowed, each with a distinct branch. The first pipeline is the primary deployment branch; keep that order consistent across branches and translations.

## `<slide>`

One **version of the project for one skill**. `skill` is **required**.

| Attribute | Meaning |
|---|---|
| `skill` | **Required.** `list`; one slide may serve several skills. Each skill may belong to only one *public* slide per project |
| `info` | The explanation (element text is a fallback) |
| `media`, `poster`, `alt` | Picture/video/diagram, video poster, alternative text (searched too) |
| `stack`, `featured_stack` | Tools used / tools shown in the default view |
| `hashtags`, `tags` | Labels shown in the slide head |
| `featured` | `bool`; makes this the project's default version |

Privacy is declared only on the parent `<project>`; `private` on a slide is rejected. Slides have no children. A project's summary in Featured, page summaries and the generated desk comes from its featured (or first public) slide. The footer lists all the project's slide skills; choosing one crossfades the content and changes the fragment (`#web-app/example` → `#cloud/example`).

## `<research>`

At most one per project (it may be empty: `<research/>`). It is the project's **Overview**: a research paper written as nested, navigable `<point>` items. Everything is optional; a new project starts with an empty `<research/>`.

```xml
<research>
  <header>J122 : Jasouza / <u>Paper</u></header>
  <abstract><p>One paragraph that summarises the whole paper.</p></abstract>
  <keywords>Universal Framework, Documentation</keywords>
  <point name="Introduction">
    <p>Opening text citing <cite ref="manual" prefix="true"/>.<ref id="manual">The Citation Manual, 2026</ref></p>
    <point name="Core Premise">
      <p>Inline maths such as <equ>b^2-4ac</equ> stays in the line.</p>
      <equ id="eq_eff" name="Efficiency">\eta = \frac{V_{out}}{F}</equ>
    </point>
  </point>
</research>
```

**Structure.** A `<point name="…" [id]>` is one heading: depth 1 is `h2` (`I.`), depth 2 `h3` (`A.`), deeper points `h4`–`h6`, unnumbered. The project name is the `h1`. A point holds `<p>`, blocks and nested points in the order written. `<header>`, `<abstract>` (paragraphs) and `<keywords>` (text) appear once, before the points. The conventional sections are Introduction (History, Catalyst, Core Premise, Objectives and Scope, Value Proposition), Framework and Execution (Structural Design, Tools and Resources, Implementation Process), Results, and Discussion (Output Evaluation, Contextualization, Constraints and Limitations, Future Iterations); name them as you wish.

**Reading markup** inside `<p>`, `<li>`, cells and the header: `<b> <i> <u> <sc> <tt> <sub> <sup> <br/>` and `<a href="https://…">`. Only `http(s)`, `mailto` and `tel` links are accepted.

**Cataloged entities** each take `id` (optional, auto-numbered when omitted), `name` (listed in the *List of Contents*) and `prefix` (shown in front of the number, e.g. `prefix="Equation"`; also the text `<cite prefix="true">` prints):

| Tag | Where | Numbered as |
|---|---|---|
| `<ref>text</ref>` | inside text, marks `[n]` | `[1]` |
| `<note>text</note>` | inside text, marks a footnote | `a`, `b`, … |
| `<equ>LaTeX</equ>` | inside text: inline formula. Directly in a point: numbered block | `(1)` |
| `<fig src="/img.png" alt="…"/>` or `<fig><map>…</map></fig>` | block; an embedded Jazu `<map>` is drawn as a static diagram | `1` |
| `<table><tr><th>…</th></tr><tr><td>…</td></tr></table>` | block (`colspan`, `align`) | `I` |
| `<code><line indent="1">…</line></code>` | block (an algorithm; lines are numbered, `line` may have an `id`) | `{1}` |
| `<ol id name prefix><li>…<ol><li/></ol></li></ol>` | a list with `id` or `name` is cataloged and numbered `1`, `1.1`, `1.2.1` | `1` |
| `<ul>` / `<ol>` without `id`/`name` | plain lists | |

Add `wide="true"` to a `<fig>` or `<table>` to span both printed columns.

**Citing.** `<cite ref="eq_eff"/>` links to a local entity; `ref="objs:1.2"` (or a list item `id`) points at a list item and `ref="qsort:part"` at an algorithm line. `prefix="true"` shows the entity's prefix (`prefix="text"` overrides it), `at="line 3"` appends `, line 3`. A citation to **another project** is `<cite ref="project_id#entity_id"/>` and prints `#project_id` after the number, so renaming an entity never needs hand edits elsewhere; `ref="project_id#"` cites the paper itself and `title="true"` adds its title. A private project can only be cited from another private project, and anything missing or hidden prints `[?]` with a build warning.

The visual citation picker writes `caption="true"` for descriptive markers: a named figure shows `Fig 2: Flowchart`, a named table `II: Results`, and a named equation `(2) Mass to Energy`. Without an authored name, `prefix="true"` shows the kind, such as `Figure 2`, `Table II` or `Equation (1)`. Disabling the caption toggle inserts only the identifier. A note target uses `ref="notes/course/lesson#entity_id"`. The picker catalogs public projects and notes of the current language. References can be defined directly under `<research>` and created under List of Contents; `<note>` there denotes a footnote definition. `<blockquote>` accepts the paragraph inline vocabulary and is available in the visual editor.

**Editing.** Owners and authorized writers edit the Overview block by block while an Editor node is active. Author chips before Public/Private manage read/read-write access; the administrator stays first and cannot be removed or demoted. Save validates and stores a private draft; Publish builds and commits accumulated drafts after rechecking current permissions. Visitors read the published paper. Figures, tables and algorithms may link a research window by `window="id"`; standalone windows are allowed at the root or inside points. See [window authoring](note.md#overview) and [printing](print.md#research-papers).

## Generated desk tabs

Generated tabs include Files, Overview (when research is authored) and Version. Version lazily loads the public repository's latest 100 commits, groups merged branch commits, offers branch/tag selection and exposes a fixed-position commit graph. Failures retain the last loaded history. Private Work history, older-history pagination, historical file browsing, repository-backed Files and the contributor-only Agent remain open. See [status](../feat/objects.md).

## Related

[expertise](expertise.md) · [desk](desk.md) · [contract](../feat/objects.md)


## `<pipeline>` — repository synchronization and CI/CD

A project with `repo` or `<pipeline>` becomes a managed personal-server project. Its bare repository is created automatically at `{repos_dir}/{id}.git`. The server synchronizes each declared pipeline branch with `repo`, using the server account's SSH key or HTTPS credential helper. Git providers are ordinary Git remotes; there is no GitHub-specific API or webhook requirement.

```xml
<project id="example" name="Example" date="Jan 2026" repo="gitlab.com/team/example">
    <pipeline branch="main">
        <step name="Install CI dependencies" command="npm" args='["ci"]'/>
        <step name="Test" command="npm" args='["test"]' timeout_seconds="900"/>
        <step name="Prepare build" phase="build" command="npm" args='["ci"]'/>
        <step name="Build" phase="build" command="npm" args='["run","build"]'/>
        <step name="Deploy" phase="deploy" command="node" args='["scripts/deploy.mjs","dist"]' credentials="HOSTING_TOKEN"/>
    </pipeline>
    <slide skill="web-app" info="Project description."/>
</project>
```

The real Jazu definition in [content/projects.xml](../../content/projects.xml) declares its npm installation, types, tests, content check, build and Cloudflare Pages/R2 publication with these same generic rules. No project-specific pipeline commands are hardcoded in the server. Projects without a pipeline synchronize committed changes without running build/deploy commands. `<pipeline branch="main"/>` can select a non-default branch for a sync-only repository.

For public projects, `repo` also supplies the preferred clone/fetch provider when deploying the Worker through Terraform. HTTPS providers and standard GitHub SSH URLs are supported for public read routing; absent/unavailable providers fall back to the Pi. Reapply Worker infrastructure after changing these declarations. Only the Worker receives the routing map; repository metadata remains excluded from public page payloads. Pushes always use the personal server. See [Git read routing](../arch/nodes.md#provider-first-git-reads).

### Pipeline attributes

| Attribute | Default | Rule |
|---|---|---|
| `branch` | `master` | Git branch to receive, synchronize, test and deploy (unique within the project); a safe branch name without traversal, empty segments or `.lock` components |
Upstream sync runs once on startup or a changed source declaration. Later updates use local post-receive jobs or explicit sync; external webhook ingestion is not implemented. No interval polls run.

### Public desk extensions

A pipeline can also contain `<menu>`, `<window>` and `<action>` children. Menus and windows join the generated project desk after its ordinary content; each pipeline's action links appear in a `Pipeline: {branch}` menu foot. These are public presentation declarations: use published documents and links, never credentials or private logs. Only direct `<step>` children and their nested steps enter execution policy. Commands, step arguments and credential names are excluded from generated page markup/payloads.

```xml
<pipeline branch="main">
    <step name="Check" command="npm" args='["test"]'/>
    <menu name="Build notes"><entry name="About the build" data="Published explanation."/></menu>
    <window type="text/plain" data="An editable public example." edit/>
    <window split="1" view/>
    <action text="Open server" link="/server"/>
</pipeline>
```

Pipeline window split IDs start at 1 within that pipeline and are rebased when merged into the project desk. Omit the child MIME to mirror a parent in another mode; selecting a MIME requests conversion. Inline `data` initializes the runtime document as well as the no-JavaScript presentation. Action links retain normal navigation and authentication behavior; declaring a link does not grant execution permission.

### `<step>` attributes

Steps run sequentially in authored depth-first order and normally stop at the first failure. A step with `continue="true"` retains its failure while allowing following steps to run. Nested steps inherit their parent's phase; phases must appear in `ci`, `build`, `deploy` order. Step names must be unique within a pipeline.

| Attribute | Default | Rule |
|---|---|---|
| `name` | Required | Nonempty name shown in CI status and private logs |
| `command` | Empty | Executable, such as `npm`, `node`, `python3`, `cargo` or a checked-in executable script; omit for a log-only point |
| `args` | `[]` | JSON array of strings, passed as separate arguments; never an implicitly evaluated shell command |
| `phase` | `ci` | `ci`, `build`, or `deploy` |
| `timeout_seconds` | `600` | Integer 1–3600 |
| `continue` | `false` | Continue after this step fails, preserving the failed result |
| `credentials` | Empty | Comma-separated environment variable names, e.g. `CLOUDFLARE_API_TOKEN,CLOUDFLARE_ACCOUNT_ID`; permitted only for `deploy` steps. Values come from the private service environment, never XML. Runtime controls such as `HOME`, `PATH` and `NODE_OPTIONS` are rejected |

`node` uses the running Node executable. On Windows, `npm`/`npx` use their Node CLI without routing arguments through `cmd.exe`. Other Windows commands must be executables or Node scripts, rather than `.cmd`/`.bat` files. For complex commands, put the logic in a versioned script and pass its filename in `args`.

The supported argument substitutions are:

| Variable | Meaning |
|---|---|
| `${project}` | Project id |
| `${branch}` | Pipeline branch |
| `${commit}` | Exact tested commit (or current checkout commit for a direct file-change build) |
| `${mirror_dir}` | Absolute path of the shared, approved public Git mirror overlay |
| `${publish_state}` | This project/branch's private publication fingerprint state file |

Unknown substitutions, malformed argument arrays, invalid phases, duplicate step names, duplicate pipeline branches and unknown attributes fail content validation. Arguments containing XML-sensitive characters still need normal XML escaping. Repository URLs must use HTTPS or SSH and cannot contain passwords; HTTPS URLs cannot contain an embedded username/token.

### Execution and visibility

1. An external branch update or a committed change in the Pi checkout fast-forwards the bare hub and queues CI. An authenticated push to the personal hub queues the same pipeline. Histories are never force-overwritten; divergence requires an owner to merge them.
2. `ci` steps run in a clean, isolated checkout of the exact commit, with a scrubbed environment. The existing local `build/` artifacts and `content/media/` inputs are restored when present. CI failure leaves the deployment checkout and public mirror at their approved version.
3. After CI passes, the server creates or fast-forwards the working checkout, switching to the selected pipeline branch when multiple branches are declared and synchronizes that tested commit to the external repository. The checkout cannot silently run an independently advanced, untested HEAD.
4. `build` steps run in the working checkout without service secrets injected into their environment. `deploy` steps then receive only their requested credential names. CI and build use different checkouts, which is why the npm example prepares dependencies in both.
5. Successful public project jobs queue the engine's build/publication pipeline to upload approved Git mirrors to Pages/R2. New public managed ids are published in `projects/git.json`; the Worker uses this catalog when `PUBLIC_PROJECTS_MANIFEST` is configured. Private projects are excluded from this catalog and from public mirrors.

Local changes must be committed before they synchronize. Uncommitted edits are never sent upstream. Jazu retains its direct working-file build watcher; those CD-only builds do not synchronize uncommitted data. Matching branch tips do not generate another job, preventing a synchronization feedback loop.

A project marked `private="true"` remains private even when an operator has a public default. An operator may further restrict visibility or set `active: false` in `server.json`. Repository metadata and pipeline commands are server configuration, not rendered content. A managed project that is archived retains its last CI-approved mirror without exposing its review branches. Existing archive-only repositories retain their read-only behavior.

### Private paths and translations

The default working checkout for another project is `{state_dir}/work/{id}`. Private runtime state lives at `{state_dir}/projects/{id}/`, while job logs remain in the common `{state_dir}/runs/`. To reuse an existing repository in the Pi user's home directory, set its private path mapping:

```json
"projects": {
    "example": {
        "dir": "/home/jason/example",
        "path": "/home/jason/repos/example.git"
    }
}
```

The engine project's working path still comes from `site.dir`; `site.project` identifies the engine, not the only project allowed to run CI. Local paths are not accepted as `repo` URLs. Use `dir`/`path` in `server.json` for those paths. The old top-level `upstream` operator setting remains a compatibility input for the engine; new declarations belong in project XML and take precedence.

For translated `<project>` roots sharing an id, declare `repo`/`pipeline` once or repeat identical declarations. Conflicting repository URLs, branches, visibility or steps are rejected by the server catalog. The idle runner reloads the reviewed engine checkout's catalog after engine updates and creates hooks for newly managed projects. Changes committed only in a project's own upstream do not replace the engine's pipeline policy.


### Staging and other deployment branches

Declare another `<pipeline branch="staging">` under the same project, after the primary pipeline. Any branch name is supported; the listener has no Jazu or staging hostname logic. Each pipeline has its own ordered commands and deploy arguments. Jazu's concrete example builds with `--base_url https://staging.jasouza.com` and publishes with `--pages_project jazu-staging --branch staging --assets_bucket jazu-staging-assets`.

All branches share one deployment checkout and one sequential queue. The existing exact-commit CI workspace is reused across branches; no branch worktrees or second deployment repositories are created. CI passes before the server switches the deployment checkout, then runs that branch's build/deploy steps and leaves it checked out. Another branch update (or explicit `node admin run --branch ...`) switches it again. Dirty files, independently advanced target branches and divergent histories are refused rather than reset. A failed staging test does not change the deployed checkout.

Sync status, CI approval and publication state are isolated per branch. The primary branch retains its existing state paths; other branches use `branches/<URL-encoded-branch>/` below the project's state directory. Identical commits on two branches still run both pipelines. A declared upstream branch that has never existed is idle until created. Only owners/local operators may push any declared pipeline branch; collaborators with write tokens use review branches.

The public clone mirror continues to advertise only the primary branch and its approved tags. Staging does not change that mirror or queue a production mirror publication. A CD-only mirror-publication request for the primary engine branch is deferred while its checkout is on another branch; it is included when the primary branch next updates. Direct file edits run the pipeline of the currently checked-out declared branch.

Use `node admin run --project <id> --branch staging`, `node admin status --project <id> --branch staging`, or `GET /api/_/ci/<id>/runs?branch=staging`. For Jazu deployment instructions after merging this feature, see [staging setup](../arch/staging.md). Keep all engine branches on a version supporting branch pipelines; incompatible old workers fail their capability check before executing a pipeline.

Steps may nest. A parent without `command` logs a point before its descendants; phases inherit from the parent and stay ordered ci/build/deploy. `args` and credentials require a command. `continue="true"` retains the failed result in the log while permitting later steps. Repository post-receive and manual sync are available; external HTTP hook ingestion remains unimplemented.

## Visual research block editors

In an editable Overview, opening a figure zooms into a dedicated infinite map that replaces the paper area, with the same rectangle, text, image, elbow and node controls as the desktop maps at the bottom right. Back to paper applies the figure draft and restores the paper position; Cancel discards that draft. Reduced-motion preferences skip the zoom. Add/remove nodes and edit their labels above the canvas; drag nodes or draw from their ports to connect them. Pan and zoom are editor state only. The figure's visible area begins at world `(0, 0)` and extends right/down: negative geometry is retained in the source but clipped from the rendered figure. Existing image figures become image items in the canvas when applied.

Research `<map>` accepts an optional `drawing` attribute containing XML-escaped JSON: `{version:1, positions:{}, routes:{}, decorations:[]}`. Positions use node IDs, routes use `from→to` (or `link:from→to` for drawn connections), and decorations hold rectangles, styled text, images or elbows with local points and endpoint markers. Coordinates are bounded below one million in magnitude, shapes to 4,000 pixels per dimension, and drawings to 100 decorations and 400 KB. The shared validator rejects malformed geometry and unsafe image URLs. Embedded images use the normal content-root confinement, publication and private-resource checks. Figures render as origin-clipped SVG in HTML, live preview and print without JavaScript.

Equation editing takes LaTeX code directly and shows the rendered result while typing; invalid code is retained in the field for correction and cannot be applied through that editor. Table editing offers active row/column selection, add/remove controls, a header-row toggle and editable cells. Existing inline cell markup, alignment and merged-cell spans are retained; adding/removing a column inside a merged cell adjusts its span. Captions, reference IDs, prefixes and figure alternative text are editable above these fields. XML source editing remains available for all three block kinds.

## Settings and deletion on the Editor node

The site owner can send `target: "project"` editor commands: `settings` reads a project's name, description, date, visibility, collaborators and revision; `edit` with `settings` saves them; `delete` removes the project. `edit` and `delete` require the revision that `settings` returned. Both are private drafts until **Publish**.

Name, description and date change only the requested language. Visibility and collaborators change every language. Deletion removes every language's entry and keeps the project's codebase, so its ID cannot yet be used for a new project after publication. In the browser, open a project and choose **Project settings** in Sites (`desk/menu/project_settings.ts`; test with `npx playwright test -c tests/project_settings.config.ts`). The server side is `src/server/editor/project_settings.ts`.

## Authors

Research titles list explicit author membership, including public email addresses and known profile names. IEEE papers put the name above the email, or show email alone. Legacy resources without explicit membership retain authored attribution and keep unlisted external collaborator credentials private until the administrator saves membership through Overview. Local accounts appear as `{username}@jasouza.localhost`.

## Private projects

A private project is not in the built site. With the Editor node running, the Worker serves a read-only page at `/projects/{id}` to the owner and to collaborators signed in with the listed address: a site-domain address requires a JAZU sign-in, any other address a Google sign-in. Everyone else gets the same response as for a missing project. Images from the research that are not already published do not load on this page. See `cloud/router/project_private.ts` and `src/server/editor/project_view.ts`.
