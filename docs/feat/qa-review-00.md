# QA review 00

Implementation of the 24 numbered requests in the December 9, 2026 review, including the dropdown subitems under item 4. Changes are on `fix/qa-review-00`, created from local `staging`. Human visual acceptance remains pending.

| Item | Result |
|---|---|
| 1 | Shared item spacing, guides, active borders and body borders across menu trees; Computes drops its additional nesting margin. |
| 2 | Tabs show all labels when they fit, then only the active label, then icons only. Tooltips retain names. |
| 3 | Toolbars first hide labels, then unavailable buttons and empty groups according to their available width. |
| 4 | Available desktop width determines single-window mode; individual headers respond to their tile width. Dropdowns animate visible rows on every opening, dismiss on outside presses without consuming the click, and animate closing. |
| 5 | Dots have a separate wrapping row; scripted slide movement uses smooth scrolling with reduced-motion support. Skill tabs wrap below actions. Short landscape cards retain metadata and hide their content. Hidden filter fieldsets release their height. |
| 6 | Slides advance every six seconds while visible, stopping after pointer, touch, wheel or keyboard interaction. Reduced motion disables autoplay. |
| 7 | SVG background contours use fewer bands and the canvas palette; the globe has luminous primary-colored land. |
| 8 | Item heads remove their negative left margin and align guides/dots with their parent. |
| 9 | Skip-to-content is the first header focus target, centered, wrapping and transparent. |
| 10 | Creating a filesystem while a computer is picked assigns that computer as its mount parent. |
| 11 | Folder, Drive and unmount actions share geometry and paint; redundant mounted-parent text is removed. |
| 12 | Main navigation groups main pages, boxed public spaces and personal pages in that order. |
| 13 | Portrait menus disable the page's mandatory scroll snapping; tree redraws retain both menu and document scroll positions. A 60-file menu retains its 500px position through an external file refresh. |
| 14 | Empty windows and their tabs always have a fallback window icon. |
| 15 | Address fields have a visible inverse border, including their separate constrained row. |
| 16 | Portrait and coarse-pointer pages reserve a stable scrollbar gutter. |
| 17 | Background scroll effects ignore fixed desks and trivial document overflow. |
| 18 | Authored fixed window names, upload MIME/extension filters and an output-options window are supported. PNG-to-JPEG starts at PNG input, offers Upload beside Open folder, selects JPEG after upload and restores its settings when the menu opens. |
| 19 | Existing portrait left/right tab reordering is retained and used in width-constrained mode. |
| 20 | Portrait search results use a compact timeline list without unused axis height. |
| 21 | Landing work actions link directly to localized `/work`. |
| 22 | Files selection and map directory navigation synchronize in both directions. |
| 23 | Map view mode scales content to 85%; edit mode retains world coordinates. |
| 24 | Unchanged resource cards retain connected preview DOM. Camera navigation does not write layout JSON. Delete and its toolbar button support multiple selected decorations without deleting resource files. |

## Verification

Run `npm run types`, `npm run test:unit`, `npm run check`, and `npm run make`. Content validation retains existing editorial description warnings.

Run Chromium acceptance/regression tests with:

```powershell
$env:PLAYWRIGHT_CHROMIUM_CHANNEL='chrome'
npx playwright test -c tests/qa_review_00.config.ts
```

The QA suite covers focus order, dropdown dismissal, navigation groups, adaptive labels/tools, filesystem parenting, constrained layouts, PNG uploads, map persistence and group deletion, synchronized directory navigation, expertise layout/search/filter height, autoplay, portrait scroll stability, themes and the no-JavaScript fallback. It also runs the existing portrait movement, expertise variation/history and map-mode regressions. Screenshots are written under `.cache/qa-review-00/`.

Recorded checks on Windows: all 30 QA/browser regressions passed, including the three themes and no-JavaScript pages; TypeScript passed; 375 pages built; content validation passed with 304 existing description warnings; 49 focused schema, scroll, motion and map tests passed. The selective-build regression passed after source edits stopped, and the full-theme motion audit passed after recognizing native `content-visibility` as a discrete transition. ZIP validation passed using the bundled Python runtime.

Three additional preview regressions passed: inert animated SVG images and paused videos above 20 MB, moved/nested folder viewport persistence, and cancelled/sub-cell folder pans without writes. The video fixture now muxes a deterministic VP8 frame rather than depending on headless canvas capture, which produced a header-only WebM in this environment.

The complete unit run was not clean. Four unchanged platform-path tests reproduce Windows failures: the systemd/OpenRC/runit authored-site fixtures drop their drive letter and resolve to missing `D:\Users`, and the server-root confinement test uses an incompatible absolute-path fixture. These files are unchanged from `staging`; this review does not modify node updating or filesystem confinement.

The default `python` command is an unavailable Store shim here; the ZIP check was rerun successfully with bundled Python on the process PATH.
