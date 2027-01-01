# Desk-wide sites and owner editing

- [?] Overview citation editing provides searchable public project/note catalogs, nested list targets, inline footnotes, reference creation and WYSIWYG blockquotes. Sites creates authored notes and subnotes. Reading uses fading theme surfaces without block outlines and expands with the menu closed; print omits the site footer and aligns its running identifiers. Program views publish precomputed initial output and retain configurable save-triggered execution. See [the editor guide](../src/editor.md).

- [?] Canvas map editing uses the shared footer for history, Cancel/Preview/Save and guarded explicit persistence. Pending layouts survive menu switches; failed writes retain account-scoped recovery.

- [?] Note/project Overviews share the paper editor, author access chips and embedded window projections. Notes use free-form blocks; the existing runtime runs inline Python read splits, and printing captures unsaved source and current console output. Server authorization, revoked draft grants, profile names, local aliases and window/print behavior have regression coverage. See [the owning guide](../src/editor.md#overview-membership-and-windows).

- [?] Every route renders a shared desktop with a hierarchical Sites menu and its page content as the active site map.
- [?] Notes use their Overview for Sites and reading, including legacy scene/window content. A title-side video toggle switches to the existing Canvas player and offline WebM export; closing it preserves live window state.
- [?] Site navigation discards untouched new/preset windows and minimizes changed windows with required split/merge ancestors; drafts/processes and compute/filesystem selection survive, and only the destination's preset is added.
- [?] Menus follow the required order and project, authorization, compute, repository, session, window and option conditions; Rooms and server Computes work across routes.
- [?] Project research is the default static Sites body, readable without JavaScript. Sites and Overview share the paper; authorized users explicitly enter editing after the Edit availability check.
- [?] Explicit map toggling preserves the empty-desktop state; temporarily covering a selected map with windows restores it after the last visible window closes/minimizes.
- [?] Owner Sites controls edit hero attributes/body/items/actions and expertise skills/stacks, create nested pages and block deleting parents. Generated routes stay source-managed.
- [?] Project creation uses a themed project form, initializes its own codebase, opens Files and a host/shared terminal, and provides commits/branches/merges/tags in Versions.
- [?] The editor role validates owner/CSRF/signed requests and persists private, identity-scoped drafts without builds or commits. Footer Publish builds the accumulated overlay once, commits its content and swaps local served output. Discard and failed publication retain project code files.
- [?] Existing print layouts work through the Sites map container, including when windows cover that map.

- [?] Three-part footer: displayed-source connection status with app/desktop identity and native liveness before login, centered navigation, grouped page/project editing controls with unsaved-change badges, and authorized Discard/Publish controls with draft counts. See [footer runtime](../src/client.md#footer-environment-and-controls) and [editing lifecycle](../src/editor.md).

Implementation and local commands: [editor guide](../src/editor.md). Verification entry points: `tests/desk_sites.spec.ts`, `tests/note_media.spec.ts`, `tests/src/server/editor/index.test.ts`, `tests/cloud/api/editor.test.ts`, and `tests/shared/desk/menus.test.ts`.
