# Agent delivery workflow

Read from [AGENTS.md](../AGENTS.md) before editing. Detailed delivery rules live here; product vision and acceptance remain in [COMPONENTS.md](../COMPONENTS.md#document-rules).

## Working agreement

### Start here

- Follow the user's current instructions within the agent runtime's system and developer constraints. This file governs agent workflow; `COMPONENTS.md` governs the agreed product vision, component states and its own editing rules. Read more specific `AGENTS.md` files for directories you touch. If guidance conflicts and these rules do not settle it, ask before the conflicting action.
- Determine whether the deliverable is a Git checkout or an extracted `codebase.zip`. In Git, inspect `git status --short` and the current branch before editing. In ZIP mode, identify the supplied baseline and the last diff ZIP delivered in this sequence. Do not initialize Git merely to change the delivery mode.
- If Git contains unrelated staged, unstaged or untracked changes, ask the user how to handle them **before editing**. Never discard, stash, overwrite or commit unrelated work to obtain a clean status. A user-provided rename that is part of the requested task belongs to that task.
- Read the relevant implementation and tests, then make the smallest complete change. Use the current files as evidence when older map entries or guides name paths that no longer exist. Ask about missing decisions; continue independent work when possible.

### Git delivery

- Stay on the branch checked out when the task starts. Do not create, switch, rename or merge branches, create a separate worktree, rebase, amend existing commits or push unless the user explicitly requests that action. A branch with an old or nonconforming name is not a reason to rename it.
- Commit completed, validated task changes using focused commits. Stage explicit paths and inspect the staged diff before committing; include additions, deletions and requested renames. Follow the special `COMPONENTS.md` rules below.
- Before finishing, confirm the original branch is still checked out and `git status --short` is empty, including untracked files. Remove only disposable files created by this task. If permissions, failed validation or a user decision prevents completion, report the blocker and remaining paths; never claim a clean checkout without checking it.
- Commit subjects use `<type>(<scope>): <message>` or `<type>: <message>`. Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Type is lowercase; optional scope is kebab-case; message is normal readable text. Example: `fix(version-menu): preserve branch selection`.
- Only when the user explicitly asks to create a branch, use `<type>/<message>`. Allowed types: `feat`, `fix`, `bugfix`, `hotfix`, `release`, `refactor`, `docs`, `chore`; message is lowercase kebab-case. Example: `fix/version-menu-selection`. Do not prepend an agent name such as `codex/`.

### COMPONENTS.md

- Read its Document Rules before editing it. Component state/checkbox changes and their permitted blockquotes ship with the implementation that justifies them. Agents finish implemented work at `[?]` for human review; only the human accepts it as `[x]`.
- Changes to vision, objectives, component definitions/descriptions, document rules or other substantive content require user authorization and a separate commit whose subject starts `docs(component): `. That commit contains **only `COMPONENTS.md`**, with no other file additions, edits, renames or deletions. Make an authorized vision change before implementation; if it emerges during work, first commit the task's existing work as required by the Document Rules.
- Do not silently rewrite objectives discovered to be unsuitable during development. Raise the decision in chat, or the Agent discussion when no chat is available. Follow the document's limits on comments and states.
- `COMPONENTS.md` is authoritative for component vision and acceptance; `docs/feat/` supplies feature guides and legacy status summaries. Do not treat an old feature checkbox as proof that a component is accepted.

### ZIP delivery

- For work supplied as `codebase.zip`, return a downloadable ZIP containing complete added/modified files at their codebase-relative paths, ready to extract into the codebase root. Do not add a wrapper folder or provide only a textual patch.
- Name deliveries `codebase-00.zip` through `codebase-99.zip`, increasing by one for each new delivery in the same sequence. The first diff is relative to the supplied codebase; each later diff contains **only changes since the immediately preceding delivered diff**, even if the user has not applied it yet. Never silently reset numbering or overwrite a delivered ZIP; ask for a fresh baseline after `99`.
- Diffs are incremental, not cumulative: to apply `codebase-04.zip` after applying `00` through `02`, the user must apply `03` first. State the predecessor required by each delivery. If the baseline or predecessor is unavailable, ask for it before claiming to produce a valid diff.
- A ZIP cannot remove old files. List every required deletion explicitly in chat using codebase-relative paths. Treat a rename as the complete file at its new path plus a deletion instruction for the old path. Keep deletion instructions associated with their delivery.
- Include only changed deliverable files; exclude secrets, dependencies, caches and generated build output unless those outputs are explicitly requested. Inspect the ZIP's file list and contents against the preceding baseline before sending it. `npm run pack` makes a full source archive, not an incremental delivery.
- Apply the same component authorization and change-separation rules in ZIP mode. When no Git history can be delivered, identify substantive `COMPONENTS.md` changes separately in chat so the user can commit that file alone as `docs(component): ...`.

### Validation and handoff

- Run checks appropriate to the change. Changes affecting generation require `npm run types`, `npm test`, `npm run check` and `npm run make` per `docs/README.md`; UI/runtime changes also need the relevant browser regression. For documentation-only changes, check links, paths, policy consistency and `git diff --check`; avoid unrelated builds.
- Tests that create synthetic repositories may create branches inside those disposable fixtures; they must not change the working repository's branch. Keep fixture writes and build outputs isolated from active watchers and owner data.
- Report actual results, failures and checks that could not run. Do not suppress warnings or label unverified work as tested. Missing ignored artifacts or credentials are limitations to report, not permission to fabricate replacements.
- Finish with what changed, validation performed and either the commit(s) plus Git status, or the diff ZIP link, required predecessor and deletion list. Do not deploy or publish merely to complete a local implementation task.

## Documentation maintenance

- Changed behavior belongs in its existing `docs/src/`, `docs/content/` or `docs/arch/` guide. Update the root routing index only when ownership or an entry point changes.
- Record durable discoveries in the relevant guide; cross-area constraints live in [implementation notes](src/implementation-notes.md). Correct obsolete advice instead of appending contradictions. Keep task logs, test counts and commit history in Git and chat.
- Mirror feature progress in `docs/feat/{name}.md` and `docs/feat/README.md`, following `COMPONENTS.md` states. Remove finished features from the development guide's active list. Historical feature checkboxes are not acceptance evidence.
- Keep `AGENTS.md` compact. Do not move workflow policy into `COMPONENTS.md` or duplicate its product descriptions.

## Code practices

- Implement the smallest complete solution. Reuse project facilities first, then platform/standard-library features, then installed dependencies. Add dependencies only with a concrete need. Avoid speculative wrappers, options and abstractions.
- Keep one responsibility per entity; extract when it clarifies complex logic or enables actual reuse. Preserve validation and error handling when moving code. Prefer readable code over compressed expressions.
- Use `snake_case` variables/functions and `Title_Snake_Case` types/classes, except external contracts; indent by four spaces. Follow nearby established syntax. Do not mass-reformat unrelated code.
- Explain intent, limits and non-obvious edge cases in comments. Add a concise scope block to new or substantially rewritten files describing responsibilities and boundaries; avoid narrating each statement.
- Design for the runtime and the user's device and workflow. Preserve accessibility, trust-boundary validation, meaningful errors, data-loss protection and privacy.
- Meaningful new logic needs focused regression coverage. Documentation and trivial changes need appropriate inspection rather than tests that merely mirror their text.

## Temporary implementation checkpoints

The root marker rule applies to temporary production code, configuration and authored sample data introduced or touched by the task: placeholders, hardcoded stand-ins, dummy handlers, disabled checks, temporary flags and error masking. It does not imply that existing unreviewed code has been audited or marked.

Place `TEMPORARY-CHECKPOINT: <why>; remove when <condition>; track <issue or guide section>` immediately beside each affected block. Use the language's comment syntax. For formats without comments (such as JSON), put the marker in the nearest owning guide with the exact file path and key, or in a supported description field. Do not add unsupported keys or change payloads just to carry a marker. A distant generic TODO does not identify a block.

A temporary `try/catch`, silent fallback, swallowed error, fabricated success or skipped validation added to let a task finish requires this marker and explicit handoff disclosure. The marker never authorizes unsafe behavior or a false success report. Permanent documented recovery behavior and intentional test fixtures are not temporary stand-ins; identify temporary bypasses within them. Legitimate constants and confirmed owner data are not placeholders.

Before handoff inspect the full changed diff and run `git grep -n -- TEMPORARY-CHECKPOINT` (also search newly added/untracked files with `rg`). Resolve checkpoints by removing the workaround and updating its tracking note. Report unresolved ones; do not remove only the marker or claim a repository-wide cleanup unless audited.
