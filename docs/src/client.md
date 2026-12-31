# Browser runtime (`desk/`)

`engine/build/bundle.ts` owns runtime output. It bundles the page entry, theme
switcher and lazy shell registration as classic scripts, the shared kernel worker
and program loaders/adapters as their required modules, and boot as inline code.
All require the correct asset MIME/cache policy in `shared/http/assets.ts`.
Back to the [site developer guide](README.md).

Google sign-in uses the Worker's configured client/secret and `/api/_/session`;
browser profile data is not authentication. See the [Work guide](../feat/work.md#google-sign-in).

The inline boot entry normalizes canonical directory URLs before starting its loading lifecycle. After requesting a trailing-slash redirect it returns normally; navigation is not signalled with an uncaught sentinel exception.

## File map

Directory prefixes below are relative to the repository root; adjacent filenames share that directory. Entry points compose the
matching owners; they do not own replacement implementations of those features.

| Group | Canonical files | Role |
|---|---|---|
| Boot and loading | `desk/site/boot.ts`, `loading.ts`, `page.ts` | Initial state, resource readiness and page lifecycle |
| Navigation, header and footer | `desk/site/spa.ts`, `root.ts`, `navigation.ts`, `header.ts`, `footer.ts`, `menus.ts`, `menu_keyboard.ts` | SPA navigation, portable URLs, source status, editor slots, menus and keyboard groups |
| Expertise | `desk/site/expertise.ts`, `search.ts`, `pager.ts` | Timeline, filtering and slide paging |
| Themes | `desk/site/theme_switch.ts`; `engine/style/` | Lazy theme activation/rollback and generated fonts/styles |
| Accounts | `desk/work/sign.ts`, `accounts.ts`, `passkeys.ts`; `desk/fs/personal.ts`, `home.ts` | Sessions, account dialogs and explicit home connections |
| Live messaging | `desk/work/realtime.ts`, `session.ts`, `files.ts`, `drive.ts`; `desk/site/notice_tray.ts` | Work transport, private records/storage and notifications |
| Personal server | `desk/server/desk.ts`, `owner.ts`, `sessions.ts`, `windows.ts`, `link.ts` | Connected compute windows, terminals and owner controls; see [Server](server.md) |
| Workspace windows | `desk/index.ts`, `desk/window/`, `desk/action/`, `desk/menu/` | Window lifecycle, viewers, actions and contextual menus; see [Desk](desk.md) |
| Filesystems | `desk/fs/opfs.ts`, `vfs.ts`, `public.ts`, `memory.ts`, `permissions.ts`, `drive.ts`, `system.ts` | Shared filesystem tree, mounts, permissions and system metadata |
| Processes | `desk/kernel/`, `desk/program/<name>/program.json`, `desk/window/shell.ts` | Shared worker ABI and executable registration; [command guide](desk-commands.md) |
| CMS | `desk/site/cms_manager.ts` and its `cms_*` modules; `desk/menu/sites.ts` | Content manager and Sites editing; [Editor](editor.md) |
| Print and note media | `desk/site/print.ts`, `desk/notes/player.ts` | Date/age updates, scene playback and export |

## Boot, theme and loading lifecycle

1. The **inline boot script** (`boot.ts`, hashed into the CSP) adds the `js` class, marks the intro, restores the stored color mode and observes the generated theme stylesheet without blocking parsing. Theme selection and activation stay with `theme_switch.ts` and `loading.ts`. It fails open if a stylesheet is unavailable (restrictive extensions): the inline layout stays usable with system fonts.
2. Inline boot replays rectangles recorded from this page's last styled render for the same orientation/width class. A fresh profile shows the signature without guessed content rectangles. It does not measure unstyled elements. Theme transitions capture the current visible layout before changing the skin. Existing rectangles pulse; reduced motion, forced colors and Pause motion stop that animation. Empty fresh layouts have no decorative rectangle animation.
3. When resources settle, complementary diagonal masks remove the placeholders and reveal the content while the neutral backdrop fades into the theme colour; the background renderer starts afterwards. Content already in view skips its entrance animation. Visible images and fonts get a bounded readiness wait.
4. **SPA page swaps** preserve the existing signature SVG. **Theme changes** pass through the neutral layout, remove the previous font stylesheet, and restore the previous theme on failure. Reduced motion and paused motion stop placeholder pulses and wipes. Without JavaScript pages use ordinary stylesheet links.
5. `html.theme_ready` marks the theme as loaded.

Boot/theme reveal clears `main`'s inert/busy state before notifying background listeners. Default and Memory initialize their scenes through their existing mount lifecycle after readiness and two animation frames, so synchronous scene/shader construction follows a paint opportunity instead of competing with the loading cover. Memory checks the active theme rather than a pending radio choice, so script prefetch cannot initialize it under another theme. Pausing or disposing a mount cancels pending initialization as well as drawing.

Optional animations use a shared bounded completion policy. Signature drawing gets its authored duration plus the same scheduling allowance used by page wipes; shrink, entrance and page reveal cannot wait indefinitely for a hidden/suspended animation. Non-rendered signature nodes skip their transforms. This does not bypass stylesheet/font readiness or change the original SVG identity.

Skeleton capture skips descendants hidden by closed disclosures before requesting layout. Boxed elements reuse their measured rectangles; computed display checks are reserved for unboxed elements such as `display: contents` groups. Cached geometry is optional: `read_shapes` rejects malformed/non-finite/out-of-bounds tuples and oversized records, bounds profiles/rectangles to the writer's limits, and ignores invalid header heights. Normal rendering then records fresh hints. Font readiness and loading deadlines retain the same contract.

Initial geometry is scheduled after `jazu:background-ready`, since `window.load` can fire before the reveal allows capture. Navigation records after its own completion. Both paths bound idle scheduling and fall back to the timer callback when `requestIdleCallback` is unavailable.

Theme grouping, window resize and reveal notifications share `desk/index.ts`'s frame scheduler. Explicit window actions still arrange immediately. Grouping responds to its theme stylesheet, not unrelated print/page stylesheets, and does not use timed retries after a theme change. The map workspace only arranges when map/window presentation changes; sidebar caption/row mutations update their content without republishing window layout events.

The shared menu keyboard owner measures visible controls across all groups before writing their tab stops. Closed disclosures, including ancestors of a nested summary, are filtered before geometry reads. Its observer responds to changes within a group, group insertion/removal and ancestor visibility changes; unrelated page content does not rescan menus. Dynamic disclosure and focus recovery still use the same owner.

The PWA Offline banner reflects the browser's network hint, not the reachability of a local HTTP server or native IPC. Loaded local tools may continue working; remote services and resources not yet downloaded need connectivity. The shared notification stylesheet does not disable the whole Desk when that hint changes; individual remote controllers retain their own availability and permission checks. The public snapshot cache still excludes private APIs and toolchains, and its online-only navigation policy remains separate from this banner.

`pwa_registration` keeps successful registration ownership but releases failed attempts for retry. The account menu reports snapshot checking, actual file download progress, waiting updates and readiness in the current language. Registration/download failures use the existing notice tray with a retry action; the account item also retries or checks for updates. These background operations never retain the foreground loading lock. Only messages from the current registration's installing/waiting/active workers update the UI; superseded worker events cannot overwrite newer state.

The worker retains four parallel, revision-checked downloads. On failure it aborts siblings and settles pending writes before deleting the failed snapshot. Previous snapshots remain intact until a successful replacement activates; updates still wait for older documents to close. `engine/routes/sw.js.ts` derives the snapshot namespace from the deterministic worker bundle with an empty version, including its allowlist and policy, so a worker-only update cannot delete the active worker's cache. Offline readiness does not promise that excluded Desk pages, toolchains or remote services are cached.

The output writer verifies disk bytes even when cached hashes and file sizes match. A same-size stale navigation index otherwise makes the service worker reject its atomic offline snapshot because the served bytes differ from the generated revision. Revision checks remain mandatory; repair the generated output instead of weakening worker validation.

Verify with `npm run make` followed by `npm run test:loading:browser` (needs Playwright's Chromium).

## SPA navigation (`desk/site/spa.ts`)

Same-page fragment links keep native navigation and CSS `:target` updates. Shared layout enables smooth scrolling when reduced motion is off; the router honors that CSS behavior for fragment navigation while restoring saved history positions and new pages instantly.

Eligible click = plain left click on a same-origin link (`should_intercept`): modified clicks, `target`, `download` and `/api` links are never intercepted. It fetches `{path}/index.json` (bounded timeout; on failure it navigates normally), swaps title/SEO tags/breadcrumbs/tabs/actions and main (built with `to_dom` from the vnode tree), updates history, preserves Sites row focus in an open landscape menu (otherwise focuses main content) with a polite announcement, restores scroll, never replays the intro, rehydrates desk and expertise, and prefetches on hover/focus when allowed.

Sites navigation keeps the landscape menu visible and interactive during wipes and loading skeletons, retains expanded rows by entry ID, and restores the focused row after replacing the page DOM. Browsing to another Sites row during a request retains that row’s focus. Portrait navigation closes the drawer through its existing slide transition. The shared menu keyboard owner assigns Enter to caption activation plus expansion and Space to disclosure alone.

Note routes use `data-note-reader` for a fixed, scrolling article, with or without scenes. `engine/style/note.ts` keeps the reader in document flow and the landscape menu outside that flow; portrait uses the shared drawer geometry. `desk/menu/map/workspace.ts` selects reading mode on `jazu:site-selected` for these routes and clears map preference so menu updates cannot hide the authored content. Other pages retain their existing Sites presentation.

## Footer environment and controls

`engine/tags/page.tsx` renders three slots: `.site_foot_environment`, centered Privacy/Sitemap navigation, and `.site_foot_controls` containing editor and publication slots. `desk/site/footer.ts` owns mounting, button groups, badges and displayed-content provenance. Shared geometry lives in `content/themes/init/footer.scss`; each named theme paints its controls and status dot. The existing header ResizeObserver reserves the footer's full responsive height.

Public content identifies its current host. Local serving shows the serving address and port; the pinned native `environment` RPC selects `app` or `desktop` inside Electron independently of login. `desk/host/desktop.ts` checks that IPC connection every thirty seconds and when the window becomes visible; authentication changes only privileged host discovery. Verified mode remains visible if the bridge is lost, while the dot turns red. Authenticated node-generated previews and editors retain the actual node from the editor response, independently of the selected Compute. Controllers mark rendered node-backed surfaces with `view_source`; hidden cached views do not override the page source or cause liveness checks. The footer observes workspace visibility and reuses the cached surface provenance when it becomes visible again. The indicator observes existing owner/realtime connections; a visible authenticated node-dependent document also reuses the authorized editor status request every thirty seconds. HTTP guests acquire no transport for the footer; an existing guest messaging connection contributes its actual state while mounted. Native windows observe their local IPC connection without opening an extra website socket. Gray means no required connection, orange connecting, green ready and red a lost required connection. Labels expose the state without relying on color.

Footer editor controls keep their reserved height and use independent roving-focus groups: Tab changes groups and arrows move within them. Named themes paint group borders and count badges.

## Header menus and search

The Desktop breadcrumb dropdown keeps Convert File, Edit File, View File, Compare Files, Development, Network and All tools as its default entries. Specific tools remain searchable through the existing dropdown filter. Provisional SPA breadcrumbs retain separate links and separators while the destination payload loads. Search reads `assets/nav_index.json` (path, name, info, rank, language) with a scored subsequence match; the expertise search (`search.ts`) filters timeline, dots and slides client-side across all skills.

Notification counts use positioned badges so unread updates do not resize the tray. Account separators collapse when the intervening provider actions are hidden.

## Filesystems, accounts and capability limits

`desk/fs/home.ts` owns the visitor home and explicit folder connection; its
permission state controls writes. `desk/fs/drive.ts` implements Drive-backed
storage with the account/session owners in `desk/work/`. These implementations
exist; their remaining limits are tracked in [COMPONENTS.md](../../COMPONENTS.md)
and the [filesystem](../feat/filesystem.md)/[Work](../feat/work.md) guides.

`/tmp` uses `desk/fs/memory.ts`. Published `/srv` resources come from the public
filesystem manifest; connected project and device mounts use their own providers
and permissions. `/proc`, `/dev` and executable `/bin` records belong to the
kernel. Do not seed defaults after an arbitrary storage error: reuse
`desk/fs/system.ts` only during filesystem creation. The [Desk guide](desk.md)
owns the detailed mount and preview-cache behavior.

HTTP(S) worker execution needs cross-origin isolation. A `file://` site has no
SPA, service worker or terminal workers; use the supported local server for those
capabilities. Native browser pages additionally need a connected compute-bound
browser client. The [command guide](desk-commands.md) documents actual program
capabilities and unsupported operations; a MIME entry or tool name is not proof
that a corresponding runtime feature exists.
