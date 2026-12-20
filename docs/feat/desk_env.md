# Desktop environment (`xinit` kiosk)

> Status checklist and technical contract. Overview of all features: [README.md](README.md). Developer entry: [../README.md](../README.md).

- **Code:** `extension/` (`manifest.json`, `content.js`, `background.js`, `host/`), `desk/host/host.ts`, `desk/host/proc.ts` (`host:` windows)
- **Related guides:** [README → Desk Use](../../README.md#desk-use), [extension/README.md](../../extension/README.md)
- **Component numbers** such as `1.4` are stable ids used across the docs (index in [README.md](README.md#component-number-index)).

## Status

Computes uses one **New → Compute** action. With a computer selected, it creates an overlay under that computer; with a router/filesystem selected or computer focus cleared, it creates an independent instance. Click the selected computer's heading again to clear focus. Children persist in the local catalog and read the parent's filesystem through a copy-on-write overlay stored in OPFS. Child edits and deletion markers never write to the parent; grandchildren overlay their immediate parent. Connect an unavailable parent before using its child, and delete descendants before deleting a parent. Native host/server terminals still execute on the parent machine with its normal permissions.

Virtual and Shared Computer sites use real iframes. The containing browser controls cookies, CORS and frame restrictions; ordinary iframes cannot provide separate cookie jars or override a site's CSP/X-Frame-Options. Host Computer sites in Electron use native Chromium views. Scripts and sites on native/hosted computers resolve the same browser session, including cookies, localStorage and IndexedDB. Script sessions carry their computer identity, so the same source can run independently on different children and retain its profile after a restart. A child receives a persistent browser-profile snapshot, then keeps its own changes. Node-backed computers use streamed Chromium windows with separate child profiles. JavaScript automation executes on its parent machine. No security restrictions are disabled automatically.

The running hosting service also exposes **Host Computer** to authenticated browser clients through its existing owner WebSocket. It represents the service's machine, uses the desktop's filesystem layout (including Windows drives), and streams sites through the existing video/input channel. Electron clients retain native views. Host discovery is private to the logged-in local owner; static-only hosting has no host channels. The service's configured HTTP/HTTPS listener and existing host-login requirements apply.

Regression checks: `npx playwright test -c tests/general_improvements.config.ts` covers portrait menus, VSCodium, script-free printing, outline stacking and durable child edits. `tests/src/gui/browser-profile.smoke.ts` is an Electron main-process probe with hidden windows and a local file fixture; bundle it with esbuild (`platform: node`, `format: cjs`, external `electron`) and run that bundle with Electron. It writes `.cache/native-profile-result.json` after checking inherited cookies, localStorage, IndexedDB and parent isolation.

- [/] Integrated Electron desktop: native VFS/editor save, clipboard, system volume and native-window controls exist; native window projection, full capture and Wayland input remain open. See [desktop runtime](../src/gui.md).
- [?] Window-manager adapters for i3, Sway, Hyprland and EWMH X11: validated discovery/place/focus/close operations. Live i3/X11 acceptance passed in an isolated ARM64 display; Sway/Hyprland device acceptance remains for review.
- [?] Native filesystem channel shared with the personal server; Windows path confinement regressions and native Electron open/save pass.

`[x]` implemented and verified, `[ ]` still to do, `~~struck~~` cancelled or superseded. A checked parent needs all its children checked.

- [x] Native messaging host: framing, strict request validation, real pty shells (python backend with resize, `script` fallback), flow control, hang-up on exit (`tests/extension/host/host.test.ts`)
- [x] Installer for the launcher and native messaging manifests; extension id derived from the manifest key (`extension/host/install.ts`, `tests/extension/host/host.test.ts`)
- [x] Page ↔ content script ↔ service worker ↔ host chain with origin allow-list, exercised in a simulated browser against the real host (`tests/desk/host/host.test.ts`)
- [x] `host:` terminal windows; "Open terminal" prefers the device shell when the bridge answers; WASM shell unchanged otherwise
- [x] Threat model written down ([extension/README.md](../../extension/README.md#threat-model))
- [?] Owner acceptance of the extension, native messaging and `/desk` in the target Chromium/display session.
- [?] Kiosk launcher uses the current static CLI, an explicit IPv4 loopback listener, child-owned exact readiness, a dedicated profile and bounded startup; browser/server exits clean up the owned pair. Real `xinit`/display acceptance remains with the owner.
- [?] Reload reattaches native shells in the same approved tab/origin within a 30-second grace period, restoring bounded output and live input. Tab close and grace expiry hang up the host. Simulated browser isolation/lease checks and a real ARM64 PTY retain the shell PID, variables and exit code; physical Chromium acceptance remains open.
- [ ] Optional per-session confirmation prompt before the first device shell opens

The native-host CLI and launcher have nine passing focused checks: framed stdout and origin rejection, isolated profile install/uninstall, shell-argument quoting, normal exit, startup failure, wrong readiness port, server death and browser failure. A one-shot ARM64 staging-container proof used the real static CLI and a synthetic public site; its browser stub received HTTP 200 with the expected content, and the owned listener was closed afterward. No display, real browser profile or personal files were used. Setup and environment variables are in the [extension guide](../../extension/README.md#setup-on-the-machine).

