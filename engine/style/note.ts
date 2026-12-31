/* Scene reading remains a scrolling article in both orientations and every skin. */
export const note_css = `
.research_view:has([data-note-presentation]) { position:relative; }
.research_view:has([data-note-presentation]) .research_paper_head h1 { padding-inline-end:2.5em; }
.note_video_toggle { position:absolute; inset-block-start:0; inset-inline-end:0; font:inherit; color:inherit; background:none; border:0; cursor:pointer; padding:.5em; }
.note_media[hidden] { display:none!important; }
.research_view[data-note-video] .research_paper > :not(.research_paper_head), .research_view[data-note-video] .research_paper_head > :not(h1) { display:none!important; }
.research_view[data-note-video] .note_media { margin-block-start:1em; }
@media print { [data-note-presentation] { display:none!important; } }

/* Keep screen geometry out of the book projection used for printing. */
@media screen {
/* Keep the article in document flow; the shared menu retains its own disclosure state. */
#main-content > .desk[data-note-reader]:not([data-display-mode="map"]) { display:block!important; overflow:visible; height:auto!important; padding:1rem; }
.desk[data-note-reader]:not([data-display-mode="map"]) > .desk_wbox { position:relative; grid-area:auto!important; width:100%; min-height:18rem; margin:1rem 0; }
.desk[data-note-reader]:not([data-display-mode="map"]) > .desk_wbox:not([hidden]) { display:flex!important; flex-direction:column; }
.desk[data-note-reader]:not([data-display-mode="map"]) > .desk_gap { display:none; }
.desk[data-note-reader][data-display-mode="map"] > :is(.note_scene_heading, .note_media) { display:none; }
@media screen and (orientation: landscape) {
    #main-content > .desk[data-note-reader]:not([data-display-mode="map"]) > .desk_side { position:fixed; inset:var(--site-header-inset) auto calc(var(--site-taskbar-inset) + var(--site-footer-inset)) 0; width:var(--desk-menu-width, 20em); height:auto; min-width:0; margin:0; z-index:10; visibility:hidden; }
    body:has(#head_menu[open]) #main-content > .desk[data-note-reader]:not([data-display-mode="map"]) { padding-inline-start:calc(var(--desk-menu-width, 20em) + 1rem); }
    body:has(#head_menu[open]) #main-content > .desk[data-note-reader]:not([data-display-mode="map"]) > .desk_side { visibility:visible; }
}
@media screen and (orientation: portrait) {
    #main-content > .desk[data-note-reader]:not([data-display-mode="map"]) { padding-inline-start:calc(var(--desk-menu-track, 0px) + 1rem); }
    body:has(#head_menu[open]) #main-content > .desk[data-note-reader]:not([data-display-mode="map"]) { padding-inline-start:1rem; }
}
}
.note_scene_heading { margin:2rem 0 1rem; overflow-wrap:anywhere; }
.note_scene_heading p { white-space:pre-wrap; }
.note_scene_heading img { max-width:100%; max-height:32rem; object-fit:contain; }
.note_media { margin:1rem auto; max-width:60rem; }
.note_media canvas { display:block; width:100%; aspect-ratio:16/9; background:#101827; }
.note_media_controls { display:flex; flex-wrap:wrap; gap:.75rem; align-items:center; padding:.75rem 0; }
.note_media_controls label { display:flex; gap:.5rem; flex:1; align-items:center; }
.note_media_controls input { min-width:5rem; width:100%; }
.note_media_controls button { padding:.5rem .75rem; }
.note_media_controls output { flex-basis:100%; }
@media print { .note_media { display:none; } }
`
