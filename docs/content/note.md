# `<note>`

Ideas, lessons and other information that visitors can read **and run, edit and experiment with**. Back to [content guide](README.md).

```xml
<note lang="en" id="chaos-theory" name="Chaos theory, drawn" icon="[note]" info="A tour of the logistic map.">
    <window path="chaos_theory/index.md" type="text/markdown" mode="view"/>
</note>
<note lang="ja" id="chaos-theory" name="カオス理論を描く" icon="[note]" info="…">
    <window path="chaos_theory/index.ja.md" type="text/markdown" mode="view"/>
</note>
```

A note is a **generator**: it produces the page `/notes/{id}` with a fixed, scrolling `<desk auto="true">`, and its files appear at `/srv/notes/{id}`. `/notes` is a generated listing. Nested notes form collections: a child `<note id="intro">` under `<note id="rust">` produces `/notes/rust/intro` and owns `/srv/notes/rust/intro`. IDs are safe URL segments, unique among siblings in each language; nested notes inherit their parent's language unless explicitly specified. Notes are not part of expertise.

Inside `<research>`, `<note>` remains an inline annotation with its existing research vocabulary. Root notes and nested note collections use the page vocabulary described here.

Required: `id`, `name`. Optional: `date`, `icon`, `info`, `lang`, `print`, `private`, `noindex`, `admin`, `members`, `authors`, `collaborators`. Children: `<menu>`, `<window>` (the desk's starting condition; see [desk.md](desk.md)), `<note>`, `<scene>`, `<research>`.

- Relative `path`s (`path="intro.md"`) resolve from the note's XML file and are published as `/srv/notes/{id}/intro.md`.
- Windows whose source is known at build time are **pre-rendered** (markdown as HTML, code as `<pre>`), so the article exists without JavaScript; JavaScript upgrades them to live windows.
- `/srv` is shared and read-only for visitors: their edits are in-memory overlays that vanish on refresh; they can copy files into `/home/user`.
- Put translations in the same file, one root per language, same `id`.
- `private="true"` excludes the entire note subtree from pages, resources and books. `noindex="true"` keeps its page readable but excludes it from feeds and book collections.

## Overview

New notes start with `<research kind="note"/>`. The shared Overview editor accepts free-form paragraphs, equations, figures, tables, algorithms, lists and windows at the root. Notes have no abstract, keywords or prescribed project sections. Existing window/scene notes retain their reader until an Overview is authored. A note Overview uses the IEEE research print layout; an explicit `print="book"` retains the collection book layout.

```xml
<note id="python" name="A Python tutorial" lang="en">
    <research kind="note">
        <p>Edit the example and start its output view.</p>
        <window id="source" type="text/x-python" data="print('Hello')" mode="edit" head="false"/>
        <window id="output" split="1" mode="read" head="false"/>
        <code id="example" window="source" name="Greeting"><line>print('Hello')</line></code>
        <fig id="result" window="output" name="Output"/>
        <window id="scratch" type="text/plain" data="A screen-only scratchpad"/>
    </research>
</note>
```

Linked windows replace the associated figure/table/algorithm body after the desktop mounts. `window` refers to an explicit window `id`; `split` is the one-based index of an earlier window in the whole Overview. `head="false"` hides the header. An unlinked window is standalone and never prints. Browser printing uses current window text, code or image/output; static/no-JavaScript output uses published content. See [research printing](print.md#research-papers).

Author chips before Public/Private are the membership editor for both notes and projects. The administrator is first and permanent. In edit mode the administrator can add, rename or remove other emails and toggle the pen between read and read/write. Outside edit mode the pen is disabled and add/remove controls disappear. Names come from known user profiles, with email alone when unavailable. Public author membership is intentional attribution; legacy collaborator addresses are not made public until explicitly migrated through this editor. See [server authorization](../src/editor.md#overview-membership-and-windows).

## Books

Add `print="book"` to a note or a collection parent, then print its page to paper/PDF. The built-in `<print name="book" lang="*" layout="book" size="a5"/>` supplies a cover, linked contents, chapter breaks and page numbers. Descendants appear depth-first in authored XML order, in the page's language only. Each chapter includes its published Markdown, plain/code text and image windows; browser edits, terminal/process output and network-only windows are not printed. The source link returns to the interactive chapter.

```xml
<note id="rust" name="Learning Rust" lang="en" print="book">
    <window type="text/markdown" data="A collection of published lessons."/>
    <note id="intro" name="Introduction">
        <window path="rust/intro.md" type="text/markdown" view/>
    </note>
</note>
```

Book output is hidden while reading and replaces the desktop during printing. Chapter source changes invalidate the parent book's incremental build. See [print layouts](print.md) for size, font and style overrides. Scene headings, scripts, published images and window content also enter the book.

## Scenes and video

```xml
<note id="lesson" name="A lesson" lang="en" print="book">
    <scene name="Introduction" duration="5" script="A reproducible explanation."
           image="diagram.svg" audio="narration.wav" background="#101827" color="#ffffff">
        <window path="example.rs" type="text/plain" edit/>
        <window split="1" type="text/plain" view/>
        <scene name="Next step" duration="3" script="Nested sections play after their parent."/>
    </scene>
</note>
```

`name` is required. `duration` defaults to 6 seconds and must be greater than zero and at most 600 seconds. Total media duration is limited to one hour. Optional `script` (or scene text) becomes readable prose and the video caption. Optional `background`/`color` must be six-digit hex colors. `image`/`audio` resolve relative to the XML and are published as hashed assets; only local published assets enter the video. Downloaded assets are limited to 64 MiB each; SVG rasterization requires intrinsic dimensions of at most 8192 pixels per axis. Nested `<scene>` and `<window>` are supported; window split IDs refer to earlier window siblings within that scene.

Scenes generate H2/H3/etc. reading sections and interactive windows in a fixed, scrolling desk in both orientations. The shared Sites desktop keeps its menus and compute selection; scene windows stay in authored order. SPA navigation replaces the reader/player, disposes playback and pending exports, and retains changed windows as minimized drafts. Leaving the reader restores ordinary window controls. Editing a reading window does not change the authored video. The preview uses a 960×540 Canvas driven by animation frames, with Play/Pause and a seek slider. Audio starts only after a user gesture and is stopped/restarted on pause/seek. Navigation disposes animation, audio, decoded images and pending exports.

**Render 1080p video** creates a downloadable VP9/Opus WebM using WebCodecs. It renders 1920×1080 frames at 30 fps with encoder backpressure and mixes published scene audio at its authored start time using OfflineAudioContext. Rendering is independent of real-time playback speed. Cancel works during preparation and encoding. Export requires a secure browser context with compatible WebCodecs encoders; unsupported browsers keep the readable page. Frames are repeatable for the same authored data/assets/browser fonts; byte-identical encoded video across devices is not promised. Fonts come from the browser's sans-serif family. Long text is wrapped and clipped to the slide; divide long scripts into more scenes. This initial renderer supports text and images; executable windows, arbitrary diagram/animation plugins and network-only media are not captured.

## Migration from blogs

Use `<note>` in authored XML, `/notes/{id}` for page links and `/srv/notes/{id}` for published files. The schema and editor use only the note vocabulary; migrate existing `<blog>` roots and children together. Folder names still carry no meaning; the included content now lives in `content/notes/`.

Generated static-host redirects retain existing `/blog` and `/blogs` page bookmarks and RSS/Atom subscriptions for every configured language. These URL redirects remain while published links and feed subscribers use the former addresses; they are not a second content implementation. File paths move to `/srv/notes`; update authored references to them.

Notes open in reading mode, including notes with windows and no scenes. The shared menu opens beside the reader in landscape and replaces the reader in portrait; closing it restores the article. Sites navigation selects the reader rather than the empty Sites map surface.

## Related

RSS 2.0 and Atom subscriptions are generated at `/notes/rss.xml` and `/notes/atom.xml` (prefix with `/ja`, etc. for other configured languages). HTML includes feed autodiscovery links. Only public, indexable notes in that language appear. Entries contain the title, summary, canonical URL and an ISO publication date when authored; otherwise the build date is used. No private content or script is included in feed bodies.

[desk](desk.md) · [contract](../feat/objects.md)
