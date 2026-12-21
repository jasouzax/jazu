# CMS handoff

Continue on `feat/content-management-system`. Read `AGENTS.md`, the Document Rules in `COMPONENTS.md`, and [the editor guide](../src/editor.md). Component acceptance remains with the owner; implemented features are `[?]`.

## Completed implementation

- Project creation has its own form and independent Git codebase, without Hero/Expertise controls. Files, Run and Versions work before publication.
- Content saves persist private identity-scoped drafts on the editor node. Footer Publish performs one build and content commit; other visitors continue seeing published content. Project Git operations remain explicit and independent.
- Python reads, writes and imports files through the Shared Computer filesystem. Host Computer remains registered across SPA navigation.
- New terminals follow the selected computer. Opening a terminal on a project resolves its native directory or `/srv/projects/{id}` without requiring the Files tab first.
- Sites Edit is fixed below the header without adding document height. Overview Edit remains sticky; empty outlines expose section creation in edit mode. People has an icon.
- LAN certificate fingerprints appear only in CLI output. Electron certificate pinning remains enabled.
- `gui login` / `-gl` and `serve login` / `-sl` require host authentication without guest access. The shell is hidden/inert before login; the background stays unblurred and survives login. Header/page entrances run after authentication. Logout locks the shell again. Login overrides a configured static default; explicitly combining static and login is rejected.

## Ongoing: owner verification

- Rebuild normal output and restart the source GUI: `node src/main.ts -m -gl`. LAN alternative: `node src/main.ts -m -sl :8080`.
- Check the owner's actual project, theme, account and native terminal. Current automated checks use disposable projects and local fixtures; remote deployment/node acceptance remains unverified. No deployment or push was performed.
- Run opens a shell for the project's commands; it does not guess a framework start command. Shared Computer supports the existing browser/Linux programs, not arbitrary native Linux packages.

## Validation and remaining failures

Types, content validation (305 warnings), production generation to `dist-review`, eight workflow/browser checks, five final layout/login regressions, real Worker authentication tests and an isolated real Electron TLS smoke passed. Bridge tests passed with the POSIX PTY case skipped on Windows. Native integration timeouts allow cold Windows helper compilation/startup.

The full run reported 1,078 tests: 1,060 passed, 11 failed, seven skipped. One stale bridge assertion expected discovery to change the terminal default; it was removed and the bridge suite passed afterward. The full suite was not repeated after that correction. Remaining failures are outside the implemented CMS/login behavior:

- R2 metadata MIME expectations: `tests/cloud/router/assets.test.ts`.
- Manifest URL expectation: `tests/content/migration.test.ts`.
- Missing host `python` executable for independent ZIP verification: `tests/desk/window/folder/files.test.ts`.
- Theme motion and generated glyph expectations: `tests/engine/check/motion_site.test.ts`, `tests/engine/style/icons.test.ts`.
- Two kiosk fixture deadlines: `tests/extension/xinitrc.test.ts`.
- Local API file-channel timeout: `tests/src/action/serve.test.ts`.
- Missing groups on existing `make watch/on` modifiers: `tests/src/cli/help.test.ts`. The new GUI modifiers have groups.
- Missing fixture `missing.env`: `tests/src/cli/schedule/process.test.ts`.

Use focused checks before repeating the expensive full suite. Browser fixtures serve `dist-review`; see `tests/cms_projects.config.ts` and `tests/desk_browser.config.ts`. Diagnostic logs remain ignored under `.cache/login-fixes-*.log`; temporary diagnostic scripts/configurations were removed. Do not treat the full suite as green or silently change unrelated policies to satisfy its assertions.
