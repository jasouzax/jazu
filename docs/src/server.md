# Node runtime

Node and project ownership, JAZU accounts, per-user rights, approved project actions and recovery are documented in [Resource access](resource-access.md).

The optional `editor` role validates owner content operations, commits on the current branch, builds and serves without publishing externally. Use `node src/main.ts -s -no` for an attached local editor. See the [editor protocol and lifecycle](editor.md).

The personal server lives in `src/server/`, uses the root package and starts through `node src/main.ts node`. It has no separate package or installation. Run `npm ci` once at the repository root. Public settings come from the selected site config; private values are scoped by the CLI registry. The runtime never loads a second `.env`.

`node repo`, `node api`, `node pipeline` and `node browser` select local roles. `node repo api` composes them through the scheduler. No role selects the configured roles for this hostname, otherwise every role. `services` explicitly selects all roles. The people service is not implemented and selection fails clearly before startup. Exclusive assignments are checked against public configuration; live ownership enforcement and one shared registration across separate role processes are incomplete. Linux SSH provisioning and management are available through `node new` and `node go`; Windows local script nodes use an interactive scheduled task. See [node installation and management](action/node.md).

Repo/API/pipeline listeners enable only their selected route families. Node-only roles do not import Electron. `src/server/link/main.ts` starts the signed outbound Worker connection, file channel and native terminal channel without a display, and refuses browser operations. Each selected HTTP role has a separate default loopback port when scheduled independently; combined runtime callers can share a listener. Multi-node and coordinated role routing remain unfinished.

The browser role relaunches `src/main.ts` under Electron using the same IPC readiness boundary as the GUI. It composes the window registry, automation scripts and shared channels. Persistent browser profiles and autostart intent live under the site’s `.server/browser/`; packaged source assets are read relative to the installed module. This service is independent of `src/gui`.

Configuration uses `SERVER_AGENT_SECRET`, `JAZU_ORIGIN`, `SERVER_ROOT`, `FASTFETCH_STRUCTURE` and optional repository/listener settings documented in the root `.env.example`. Origin credentials and non-loopback plaintext Worker origins are refused. Filesystem roots accept POSIX paths and native absolute Windows paths. Native terminals use the host account and require a supported PTY backend.

Unit tests mirror source under `tests/src/server/`. Run `node --import tsx --test tests/src/server/**/*.test.ts`; the optional real Electron readiness check is `node --import tsx --test tests/src/server/browser/smoke.ts`. The source restart acceptance script is `node tests/src/server/smoke/restart.smoke.mjs`. Linux native terminal and Electron interaction checks are the adjacent `terminal.smoke.mjs` and `interaction.smoke.mjs` scripts; the latter runs with Electron and a display. Selector design is in [selector.md](server/selector.md).
