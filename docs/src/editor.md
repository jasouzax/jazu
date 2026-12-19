# Website editor node

Every route is a preset of the shared desktop. Sites contains the hierarchical, language-specific sitemap; its map holds the page's hero and expertise blocks. Navigation discards untouched new/preset windows, minimizes windows changed by the user (including required split/merge ancestors), opens the destination map and adds its configured windows. Merely focusing, minimizing or opening a window does not retain it. Existing drafts, processes, compute selection and filesystem handles survive SPA navigation. The map button explicitly toggles the map preference; opening a window covers it temporarily, and closing/minimizing the last visible window restores it.

Site maps use the main page scrollbar in both orientations, with its gutter always reserved. Every section reserves the measured header, taskbar and footer heights. The footer stays fixed above the portrait taskbar; body padding reserves its space separately from the taskbar margin. Windows and canvas maps retain the desktop grid viewport. Covering a site map with windows temporarily preserves its document scroll position, while page/fragment navigation selects the new destination. The portrait menu overlays the rendered map and leaves its scroll position intact.

The contextual order is Sites, Overview, Rooms, People, Computes, Files, Versions, Sessions, Windows, Options. Selecting Overview enters its document map even when preset windows are open; its loaded research resets when SPA navigation replaces the source map. Overview requires a child of `/projects`; People requires an existing authorization (currently the owner); Files requires a computer/filesystem, Versions requires `.git` in the selected directory, Sessions requires a node supporting API/browser sessions, Windows requires a window, and Options requires applicable focused-window controls. Rooms and authorized server Computes are available on every route. People lists existing authorized Work contacts; its separate graph service and regional grants remain tracked in COMPONENTS.md. Files-selected Versions exposes Git metadata and recent ref updates, while published repository history uses the existing history API.

Run the source entry with an attached local editor:

```powershell
node src/main.ts -s -no
```

`-no` is `--node-editor`. The scheduler attaches it to the local cloud's signed origin after serving is ready. The existing host login grants owner authority. A static-only `-ss` server cannot provide this API. A standalone `node editor` role exposes the signed origin listener and serves its static output; existing node registration/tunnel configuration supplies remote access. Existing roles retain their port assignments.

The owner's Sites tools create nested pages, edit the current page and delete childless pages. New pages require an existing parent and cannot replace generated routes or reserved API/asset/People routes. The root cannot be deleted. Deletion is language-specific, but children in any language block deleting their parent. Generated pages must be edited through their source resources; the editor explains this instead of creating a conflicting page.

Hero editing exposes authored attributes, body text, existing inline markup, items and actions, including print/primary toggles. Items, actions and blocks can be added, removed and reordered. Expertise editing exposes skills, stacks and their properties; projects/events remain derived from content.

`desk/menu/sites.ts` calls `POST /api/_/editor` with the owner session and CSRF headers. `cloud/api/editor.ts` rechecks owner/passkey authority and sends a bounded, body-signed request as `editor-owner` to the configured node. Browser credentials never cross that transport. When registered editor nodes exist, the selected editor compute or first editor is used; polling stays pinned to that node.

`src/server/editor` serializes transactions on its starting Git branch. It refuses uncommitted content/config changes and checks the source revision before writing. It validates XML, builds into `dist-editor`, verifies Git/source stability, then commits only the affected file as `content({path}): edited through website`. Other staged files stay staged. Failures restore its own write without overwriting outside edits. Success swaps the prepared build into the served output and retains `dist-editor-previous`. It never pushes, switches branches, merges or deploys.

Mutations return a job ID immediately. Authenticated status polls report completion or the actual error; the browser retains drafts and blocks navigation while saving. Jobs are bounded and held in memory. After a node restart, reload before retrying: revision checks reject a stale draft if the operation already committed. Independent writers/build watchers should use a separate checkout/output.

`tests/src/server/editor/index.test.ts` verifies commits, translations, nested-page deletion, rollback, signed/replayed HTTP operations and served-build replacement. `tests/cloud/api/editor.test.ts` verifies owner/passkey/CSRF enforcement and credential isolation. Run browser checks with `node src/main.ts test browser desk_sites`; they use isolated output `dist-review` on port 8125.
