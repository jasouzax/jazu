# Code reuse, implementation integrity and architecture audit

Audited revision: **`62c33ed`**, branch **`feat/project-polishing`**. The audit observations below describe that revision. The remediation status records subsequent code changes separately; original evidence and line references remain historical. Component acceptance is unchanged.

The most consequential problem is **successful-looking behavior that does not perform the named operation**. At the audited revision, artifacts accepted invalid Rust/Java input, passed invalid archive/PDF checks, simulated Python installation, and produced silent or header-only audio. CMS work also introduced a second browser ZIP implementation, separate translation dictionaries and a destructive plugin-menu replacement lifecycle.

## Remediation status

Cleanup base: `60df228` on `staging`, in `C:/Users/jazo/Documents/jazu` (not `jazu_2`).
Active cleanup branch: `chore/codebase-cleanup`.
These statuses cover only the changes described here; the audit is not a claim that
all findings are resolved.

| Findings | Status | Implemented change / remaining work |
|---|---|---|
| F05, F06 | Resolved for local codec operations | `opusenc`/`opusdec` and `oggenc`/`oggdec` are pinned upstream CLI builds with their real libraries, manifests, licenses and source archives. Fake headers/silence handlers and unused `stb_vorbis.h` are deleted. Native FFmpeg interoperability and Chromium decoding verify real mono/stereo signals and durations; malformed inputs fail. Optional HTTP/FLAC input and device playback are disabled. |
| F07, F08 | Resolved for the declared browser ports | Pinned upstream QPDF 12.4.4 and 7-Zip 26.06 standalone `7za` replace the custom qpdf handler and private 7z container. Superseded handlers/registrations are deleted and their suites rebuilt. Worker tests read compressed PDF object streams, select/rewrite pages, reject malformed PDFs, exchange archives with native 7-Zip and reject corrupt payloads. Chromium verifies persistent files and failure statuses. Source, dependencies, port recipes and licenses accompany the artifacts. The archive variant/alias limits are documented in the command guide. |
| F13 | Resolved for the reported builder paths | The existing BusyBox and common builders/packagers write `build/<package>`, read the htop patch from its owner, require runtime inputs and update manifest hashes. TinyCC owns its helper/runtime files with configurable caches. BusyBox and Fastfetch, htop/ncurses, TinyCC and jq rebuilt in WSL with pinned sources and strict link checks; ncurses uses native build generators. The custom i386 runtime and pre-existing x86-64 snapshot limits remain documented. |
| F12 | Resolved | Deleted the superseded Lua parser, variables, evaluator and dispatch branches from `lang_suite.c`, plus its unregistered Scheme alias. Rebuilt Lisp/BASIC retain their custom implementations; Lua remains the existing upstream package. |
| F11 | Resolved | Python/Clang images declare runtime adapters without nominal WASM, loader or checksum fields. Kernel launch skips unused compilation; the bundler, artifact checker and bootstrap inventory distinguish those contracts. Deleted the old C frontend sources and obsolete map entries; adapter recipes remove stale generated binaries and package the current TS source/licenses. Genuine Pyodide and Clang WebC assets remain required. Unit tests verify no adapter WASM fetch; Chromium runs real CPython and C workflows. |
| F14 | Resolved | Cloud server and device host import `shared/protocol/codec.ts`; local codecs removed. |
| F15 | Resolved for the reported copies | Server terminals reuse the shared PTY helper. Six consumers now compile the single `desk/program/common/cjson` copy; unused XML copies are deleted. Manifests declare shared source/header dependencies, retained with original notices in source archives. The existing `atob` package owns both Base64 aliases; the duplicate `btoa` package is removed. Bounded stdio buffers avoid excessive browser storage operations, and stream errors fail explicitly. Independent Node encoding and Chromium persistent binary/JSON checks cover the rebuilt commands. |
| F16, F31 | Resolved | CMS uses the existing `zip_blob`; duplicate CRC/ZIP implementation and unused starter client module removed. All installer/publish test callers updated. |
| F17 | Resolved for the reported transport/output copies | All three worker adapters use `desk/kernel/rpc.ts`; output is chunked and partial writes are checked. Runtime-specific path, descriptor and errno policy remains local. Shared reply bytes are copied before browser `TextDecoder` decoding; the browser regression covers this transport contract. |
| F18 | Resolved | Account/network processes reuse `desk/menu/computes/selection.ts`; environment, live snapshot and storage precedence is unchanged. |
| F19 | Resolved | Files tree and folder windows reuse `desk/fs/icons.ts`, using the configured MIME/theme data. |
| F20 | Resolved | Work calls `bounded_json(request, 12000)`; its private reader is deleted. Authorization/CSRF policy stays in Work. |
| F21 | Resolved | `desk/fs/system.ts` supplies shared virtual-system metadata and explicit account/hostname overrides. OPFS and persistent compute creation reuse its non-destructive seeder. Account commands only read the database; missing/denied reads never cause a default overwrite. Provider, type and quota errors propagate. Account remounts track live handle ownership separately from replaceable tree nodes, clear owned cached aliases after unmounting and check actual directory entries before replacement. Save status preserves provider errors. |
| F26 | Resolved | Files, conversion-format identity and generated terminal lookup use `shared/mime.ts`. Static HTTP, R2 publication and Worker assets reuse `asset_content_type` in the existing shared HTTP asset policy. Physical transport suffixes/UTF-8 charsets are explicit; semantic compound names remain a Files/CLI concept, and unknown R2 metadata is retained. Conversion capability lists remain gated. Cross-consumer HTTP checks, complete worker-registry lookup and unknown-extension failures cover the projections. |
| F24 | Resolved | Plugin replacement retains the original nodes and insertion positions; unload, failed mount and failing disposal restore them. Failed startup registrations are removed; refresh failures are logged. |
| F28 | Resolved | Missing requested compiler output produces a failure with diagnostics. Preprocessing to stdout, syntax-only checks and version queries do not require an artifact. |
| F29 | Resolved for the named dead functions | Deleted `bundle_js`, `pick_folder` and the latter's unreachable `add_mount`; no replacement wrappers. This is not a claim that every unused declaration is gone. |
| F01, F02 | Active-adapter false success removed | Standalone and module pip/venv operations fail explicitly and create no state; fabricated versions/inventory/downloads/config files are deleted. Python versions come from the loaded interpreter. Real persistent package management remains unsupported. The obsolete C evaluator and nominal artifact path are removed under F11. |
| F09 | Partial | GCC/Clang aliases now query the actual backend instead of printing invented GCC versions, installation paths and build transcripts. Custom WAV commands identify themselves as JAZU WAV tools; compressed audio uses the upstream identities. Other custom-tool banners remain open. |
| F10 | Partial | Regression coverage now checks rejected Python operations, menu restoration, large/partial binary I/O, nested headers and missing compiler outputs. Removed the worker test's forced `process.exit(0)` and replaced global handle unref with `Wasmer.close()`. Native audio/archive interoperability, corrupt payload rejection and compressed PDF structure/page-selection checks replace magic-header assertions for the rebuilt ports. Rust/Java and other custom suites still need stronger compatibility/negative coverage. |
| F27 | Partial | Source paths no longer collapse to basenames; `-I` paths are forwarded, nested common-header trees use the actual `list` RPC, file I/O is bounded and closed in `finally`, writes honor partial progress, and outputs are replaced. Extensionless/unusual headers, includes outside captured trees and additional include flag families remain work; see the command guide. |
| F23 | Resolved for the reported catalogs | People, Versions, Computes node kinds and map toolbar controls reuse configured serialized glyphs; their inline SVG catalogs are deleted. SVG map geometry and authored artwork remain. Dialog primitives receive the configured close glyph explicitly; account/header serialization and standalone CMS callers supply it without importing Desk state. |
| F22 | Partial | CMS manager and settings use configured `cms_*` labels through an injected lookup, with the actual document language in requests. Standalone CMS tests include a third-language regression. Computes creation, router/mount controls, status and connection messages also use configured text, with owner-supplied third-language browser coverage. The required Personal home controls again call the existing account-home service. Native/standalone browser dictionaries and lower-level network diagnostics remain open. |
| F25 | Partial | Artifact validation discovers declared program manifests instead of maintaining a second package-name list. Build publication and kernel registration now share an order-independent ownership validator; Tree explicitly replaces BusyBox’s `tree`, while ambiguous/cyclic registrations fail before mutation. The bundler reads BusyBox aliases/version/hash from its refreshed manifest. The manual `tools` catalog, TypeScript overlays and broader provenance gaps remain open. |
| F30 | Partial | Desk/audio build and test guides route to current owners. Stale catalog-MIME, portable-manifest-link, CLI grouping and environment-refresh assertions were corrected without restoring fallbacks. The client guide now maps current `desk/` owners and removes false unimplemented-feature claims. Other historical maps/commands remain open. |

Remaining findings (including partially resolved scopes): **F03–F04, F09–F10, F22, F25, F27, F30**.
The Rust/Java imitation WASMs have not been replaced. Their passing
signature/banner tests do not establish compatibility. Do not treat TS adapter
fixes as a correction to those artifacts.
No new temporary production bypass or dummy runtime was introduced by this pass.

Validation: typechecking; focused kernel RPC/compiler/JSON and plugin DOM
regressions; existing CMS installation/publication, codec, host, Work,
Python-filesystem and architectural checks. A separate real Wasmer probe compiled
valid C with source-relative and nested include headers to WASM and rejected
invalid C. These probes establish the exercised behavior, not complete upstream
compatibility or full browser acceptance. Final broader-check results are recorded
with the delivery rather than preserving transient test counts here.

### Broader validation followups

Repository and Chromium checks also exposed issues outside the codec changes.
The stale MIME/link/CLI assertions were corrected and rerun. These failures remain
open; their assertions have not been suppressed:

- `tests/engine/check/motion_site.test.ts`: shared map-node styles transition
  `left`/`top`, producing layout-motion findings in the authored themes.
- `tests/engine/style/icons.test.ts`: independent decoding finds the vscodium
  font missing registered glyph `U+F0056`. Numeric/token declaration mixtures are
  accepted by the check; actual generated glyph coverage is still required.

Resolved followups:

- `tests/desk_shortcuts.spec.ts`: executable mounting resolves the current
  tree node after preparing the catalog, and disclosure replaces a pending row
  even if repository/map inspection already loaded its children. The browser
  can browse `/bin/cat` and drag it into a window before opening a terminal.
  Menu groups expose one Tab entry, arrow/Home/End travel, Enter disclosure and
  Space activation; native input behavior is retained, and disclosure does not
  select a different compute. The manual catalog, TypeScript overlays and
  provenance gaps remain open under F25.

- `tests/blog_media.spec.ts`: the existing scene renderer now runs alongside
  Sites content. The reader publishes H2/H3 headings, timeline JSON and ordered
  windows; SPA transitions transfer those nodes and fixed flags, retain drafts,
  and restore ordinary controls on exit. The existing player owns cleanup.
  Browser coverage includes portrait/landscape, Japanese, no-JS reading,
  draft retention, 1080p VP9/Opus export, cancellation and unsupported encoders.
  The export fixture follows the boot redirect to the trailing-slash URL and
  asserts that its published audio reached the player before inspecting output.
  Native decoding also verifies nonzero stereo samples and track duration,
  bounding Opus padding by the file's final packet while keeping video timing
  frame-exact. Sites regressions resolve portable links with `page_pathname`
  and activate preset tabs from the authored network map state.

- `tests/engine/tags/scene.test.ts`: embedded desk JSON escaped `<` alone;
  serialization changed `>` and `&` into literal HTML entities. The existing
  shared JSON helper is extended/renamed to `json_script_text` and reused by
  desk, scenes and SEO. Exact HTML equality and decoded values are preserved;
  script-closing text, entities, icon glyphs and emoji have regression coverage.
- `tests/src/action/serve.test.ts`: the test sent a native Windows path instead
  of a desktop virtual path. It now uses `create_host_fs(...).virtual(...)` and
  rejects `fs_err` replies with their real error rather than timing out. The
  complete local-serving suite passes, including supervisor restart/persistence
  and logout revocation. Production filesystem validation remains intact.

The desk browser harness now uses an explicit public environment fixture instead
of loading owner accounts/cloud credentials. It creates a window through the UI
before opening a terminal. This preserves production authentication rules while
making HTTP browser regressions independent of local account configuration.

Rebuilt binaries are present locally. The local candidate
[artifact manifest](desk/program/artifacts.json) describes 342 verified files in
an archive of 158,341,006 bytes (SHA-256
`8e35483020ad814cc4d99ac69aa6a3be6bc400ffd2ed9cb38fabe35e8b67f55c`).
The archive is prepared under `.cache/program-artifacts/`; staging publication
awaits operator approval through the
[existing workflow](docs/feat/cicd.md#provisioning). The candidate manifest must
remain uncommitted until its public bytes are verified. Clean CI restoration of
the newer recipes is not ready while that publication is pending.

## Scope and interpretation

- Enumerated 1,779 tracked files and 878 source files under `engine/`, `desk/`, `cloud/`, `shared/`, `src/`, `extension/`, `ops/` and `build/`, using TS/JS/Python/C/header/SCSS extensions. Vendor files are included in the census, not treated as agent-written code.
- Inspected current manifests, active runtime dispatch, relevant implementation, tests and guides. Normalized 795 TS/JS files with esbuild for an exact named-function-body comparison. Byte-compared source files for identical copies. These are conservative duplication searches, not a semantic proof of every possible duplicate.
- Ran eight isolated WASM probes and three Python-adapter probes. WASM probes used the existing local loaders and in-memory Emscripten filesystems; all tested WASM bytes matched their current manifest hashes. They did not touch owner files or use remote services.
- Exercised the current plugin menu lifecycle in an isolated DOM fixture with synthetic authentication/transport, reproducing the missing built-in menu after sign-out.
- Checked the existing import-boundary regression and ordinary typecheck. Also ran an additional unused-locals/parameters diagnostic and inspected selected failures.
- Read the new project, CMS, browser and plugin owners. Missing integration already documented in component states is identified separately from invented success or duplicated implementation.

This is a broad source audit with focused executable verification, **not a claim that every line or user flow has been verified**. No conclusion about AI authorship can be established from these patterns. Here, “slop” means an observable defect, duplicate owner, misleading implementation or unmaintained workaround, not a style preference.

Priorities: **P1** = false success, lost information or user-visible correctness/lifecycle defect; **P2** = duplicated ownership, misleading compatibility, broken development route or architectural drift; **P3** = smaller dead-code/documentation/boilerplate cleanup. **Executed** means reproduced during this audit; **source-confirmed** means supported by current code, without a full browser/upstream acceptance run.

## Findings index

| ID | Priority | Finding | Evidence |
|---|---|---|---|
| F01 | P1 | Python installation and package inventory are simulated | Executed |
| F02 | P1 | Virtual-environment commands create scaffolding without isolation | Source-confirmed |
| F03 | P1 | Rust/Cargo report compilation/checking without a Rust compiler | Executed |
| F04 | P1 | Java compiler turns invalid source into a fixed class template | Executed |
| F05 | P1 | Opus decoder returns fabricated silence | Executed |
| F06 | P1 | Opus/Vorbis encoders emit headers without encoded samples | Executed |
| F07 | P1 | 7z writes a private container and claims successful archive validation | Executed and source-confirmed |
| F08 | P1 | qpdf reports a successful syntax check for invalid PDFs | Executed |
| F09 | P2 | Custom tools identify themselves as specific upstream products | Source-confirmed |
| F10 | P1 | Tests enshrine signatures, banners and self-roundtrips as compatibility | Source-confirmed |
| F11 | P2 | Superseded Python/GCC implementations remain built and fetched | Source-confirmed |
| F12 | P2 | Superseded Lua evaluator remains inside the language suite | Source-confirmed |
| F13 | P2 | Program build recipes retain broken paths and a developer home directory | Source-confirmed |
| F14 | P2 | Base64 codec is copied despite an existing shared implementation | Exact function-body match |
| F15 | P2 | Identical vendor/helper/PTY source files have multiple owners | Exact file match |
| F16 | P2 | New CMS ZIP writer recreates the existing browser ZIP system | Source-confirmed |
| F17 | P2 | Runtime RPC and output adapters are duplicated | Exact bodies and source comparison |
| F18 | P2 | Compute-selection policy has two identical implementations | Exact function-body match |
| F19 | P3 | Folder icon-selection policy is duplicated | Exact function-body match |
| F20 | P2 | Work body decoding recreates the shared bounded-JSON reader | Source-confirmed |
| F21 | P2 | Virtual system-account defaults are repeated across three owners | Source-confirmed |
| F22 | P2 | New and old UI text bypasses the configured translation system | Source-confirmed |
| F23 | P2 | Built-in UI SVG icon catalogs bypass theme glyphs | Source-confirmed |
| F24 | P1 | A private People plugin destroys the built-in menu on replacement | Executed in a DOM fixture |
| F25 | P2 | Executable discovery has conflicting registries and incomplete provenance | Inventory and dispatch inspection |
| F26 | P2 | MIME policy is maintained independently in several layers | Source-confirmed |
| F27 | P1 | Compiler adapter loses paths, include flags and large-file fidelity | Source-confirmed |
| F28 | P1 | Compiler output-read failure can still produce a success exit | Source-confirmed |
| F29 | P3 | Unused replacement-era functions remain in production source | Compiler diagnostic and reference search |
| F30 | P3 | Developer guides still prescribe rejected commands/obsolete file maps | Source/test/guide comparison |
| F31 | P3 | Every starter feature installs an empty client handler | Source-confirmed |

## False success and imitation tools

### F01 — Simulated Python package management

**P1 · Executed.** [Python adapter](desk/program/python_suite/runtime.ts#L133), particularly its `pip` branches, prints a fixed pip version, a fixed package list and a fabricated wheel download/install transcript. It returns before Pyodide initialization. `python -m pip ...` prints a version and returns success instead of executing the requested module operation.

Observed: installing `jazu-audit-package-does-not-exist` reported version `1.0.0`, a 12 kB download and exit 0. The probe observed only diagnostic output and an exit message; no filesystem RPC occurred. `pip list` always printed pip/setuptools/wheel from string literals. The module form also exited 0 without installation.

**Cleanup owner:** keep the genuine Pyodide owner in `runtime.ts`; use its supported package facilities for actual installation, or reject unsupported operations with a useful nonzero exit. Derive inventory/version from the runtime. Delete the fake transcript and corresponding C imitation, rather than maintaining two simulated paths. Until removed, these are unmarked `TEMPORARY-CHECKPOINT` candidates with this finding as their tracking reference. **Done when:** install/import/list/remove operate on real package state, and an invalid package fails.

### F02 — Virtual-environment success without a virtual environment

**P1 · Source-confirmed.** [Standalone venv and module handling](desk/program/python_suite/runtime.ts#L168) create directories, `pyvenv.cfg` and sometimes an activation script with hardcoded Python 3.12.0 metadata. The standalone and `python -m venv` branches implement different scaffolding. They do not install an interpreter or make subsequent Pyodide execution select an isolated package environment.

**Cleanup owner:** the same Python runtime adapter as F01. Implement one explicitly supported environment model or return unsupported; do not imply CPython venv isolation merely because a config file exists. **Done when:** a package installed into one environment is absent from another, or the command clearly declines the operation. A test that only cats `pyvenv.cfg` is insufficient.

### F03 — Rust compiler and Cargo checks are simulations

**P1 · Executed.** [rustc output generation](desk/program/rust_suite/rust_suite.c#L699) writes a shell script invoking the local evaluator. [Cargo build/check](desk/program/rust_suite/rust_suite.c#L767) writes a wrapper or prints fixed completion lines. `cargo check` does not read source or a manifest before reporting success. Reported rustc/Cargo 1.77.0 versions do not come from those upstream programs.

Observed: `cargo check` in an empty filesystem exited 0. `rustc /bad.rs -o /bad.out`, where the input was `this is not rust`, exited 0 and wrote a 35-byte shell wrapper.

**Cleanup owner:** the existing program manifest/worker contract, not a second browser kernel. Replace with a proven compiler/runtime integration or rename/restrict the evaluator and reject unsupported toolchain commands. **Done when:** invalid Rust and a missing Cargo project fail; compilation yields a real supported artifact; dependency handling is truthful. Mark retained simulation blocks `TEMPORARY-CHECKPOINT` pending removal.

### F04 — Java compilation substitutes a template

**P1 · Executed.** [compile_java_source](desk/program/jvm_suite/jvm_suite.c#L321) searches for a literal `System.out.println`, defaults to `Hello from Java WASM!`, and emits a fixed constant-pool/class template. It does not parse/typecheck the supplied Java program. The interpreter's unknown-opcode branch also silently continues. Version handling identifies this as OpenJDK/javac 21.0.2.

Observed: `javac /Bad.java` with the input `this is not java` exited 0 and produced a 234-byte `.class`.

**Cleanup owner:** `jvm_suite` and its manifest. A genuine supported JVM/compiler integration needs independent upstream-compatible tests; an educational subset needs its own name and explicit rejection of unsupported input. **Done when:** invalid source fails and output semantics depend on the whole supported program, not a fixed print template.

### F05 — Opus decoder fabricates decoded audio

**P1 · Executed.** [cmd_opusdec](desk/program/audio_suite/audio_suite.c#L502) checks for an `OggS` prefix, then writes a fixed 48 kHz stereo WAV and an all-zero sample buffer. No Opus decoding takes place.

Observed: a 28-byte file containing `OggS` and zeros was accepted with exit 0 and generated 192,044 bytes of WAV, with every byte after the header zero.

**Cleanup owner:** the existing audio conversion/runtime integration. The repository already has a real FFmpeg integration in [media.ts](desk/conversion/media.ts); reuse it where its codecs cover the requirement, or provide a genuine codec port under the current worker ABI. A C entry point can use a runtime adapter rather than imitate codec output. **Done when:** independently decoded audio preserves nonzero input samples/duration/channels, and malformed input fails. This is an unmarked `TEMPORARY-CHECKPOINT` candidate.

### F06 — Audio encoders write header-only files

**P1 · Executed.** [cmd_oggenc](desk/program/audio_suite/audio_suite.c#L418) and [cmd_opusenc](desk/program/audio_suite/audio_suite.c#L558) read WAV samples, write container/identification headers, free the samples and return success. There are no encoded audio packets in those paths.

Observed: a valid 60-byte PCM WAV containing nonzero samples yielded a 58-byte Ogg output and a 47-byte Opus output, both with exit 0. These are the sizes of the emitted headers.

**Cleanup owner:** the real media backend or a genuine upstream codec port, as in F05. **Done when:** a separate decoder can decode the output and recover the intended audio; checking `OggS` alone must fail acceptance. Mark retained header-only encoders `TEMPORARY-CHECKPOINT` until replaced.

### F07 — 7z is a private format wearing a 7z signature

**P1 · Executed and source-confirmed.** [cmd_7z](desk/program/disk_archive_suite/disk_archive_suite.c#L161) writes the 7z signature followed by raw file contents and a private name/size/offset table. Header CRC fields are zero. Listing claims `Method = LZMA` and prints fixed dates, despite the writer copying bytes directly. The test command prints success after the shallow signature/length check. Extraction can count files and print success after failed writes.

Observed: a 32-byte signature-plus-zeros file passed `7z t` with `Everything is Ok` and exit 0.

**Cleanup owner:** the package implementation and manifest. Use a genuine archive implementation, or give the private format a truthful name/extension and remove upstream claims. Preserve independent ZIP/tar support rather than extending this imitation. **Done when:** an independent 7z reader accepts generated archives, genuine upstream archives extract correctly, corrupted archives fail, and write failures propagate. A self-roundtrip through this same parser proves only private-format consistency.

### F08 — qpdf check is a fabricated verification result

**P1 · Executed.** [cmd_qpdf](desk/program/pdf_suite/pdf_suite.c#L754) checks for `%PDF-`, then prints fixed version/encryption/linearization and “No syntax or stream errors” text. It does not validate PDF syntax, references, streams or encryption state. Page counting also falls back to 1 when no page is found.

Observed: `%PDF-1.7` followed by arbitrary non-PDF text passed `qpdf --check` with exit 0, reporting PDF 1.4 and no errors.

**Cleanup owner:** the existing PDF stack, including [PDF conversion](desk/conversion/pdf.ts), PDF.js/pdf-lib where appropriate, and a genuine qpdf integration if qpdf semantics are required. Do not substitute those libraries' more limited checks and keep the qpdf name without disclosing the difference. **Done when:** malformed documents fail and every reported property is actually read/validated. This is an unmarked `TEMPORARY-CHECKPOINT` candidate.

### F09 — Upstream identities are attached to custom subsets

**P2 · Source-confirmed.** These are actual local C programs, but their version banners can misrepresent upstream provenance and compatibility. A `-jazu` package suffix does not make an independently written evaluator an upstream port.

| Current path | Claimed identity | Implementation inspected |
|---|---|---|
| [gcc.c](desk/program/gcc/gcc.c#L1), [runtime.ts](desk/program/gcc/runtime.ts#L193) | GCC 14.2.0 | TinyCC-based C driver plus a separate Clang/Wasmer runtime adapter |
| [make.c](desk/program/make/make.c#L304) | GNU Make 4.4.1 | Small custom rule/variable parser |
| [rust_suite.c](desk/program/rust_suite/rust_suite.c#L638) | rustc/Cargo 1.77.0 | Evaluator and shell-wrapper generator |
| [jvm_suite.c](desk/program/jvm_suite/jvm_suite.c#L441) | OpenJDK/javac 21.0.2 | Custom interpreter and fixed class generator |
| [perl_suite.c](desk/program/perl_suite/perl_suite.c#L358) | Perl 5.38.2 | Custom expression/script parser |
| [exec_suite.c](desk/program/exec_suite/exec_suite.c#L981) | Box86 0.3.2, Box64 0.3.0, Wine 9.0 | Local instruction interpreters/ELF and PE loaders |
| [pdf_suite.c](desk/program/pdf_suite/pdf_suite.c#L206) | Poppler 24.02.0, qpdf 11.9.0 | Local PDF scanners/writers |
| [audio_suite.c](desk/program/audio_suite/audio_suite.c#L208) | SoX/vorbis-tools/opus-tools | Custom WAV operations, stb Vorbis decoding and the simulations above |
| [doc_suite.c](desk/program/doc_suite/doc_suite.c#L315) | Antiword 0.37 | Local document byte/text scanner |
| [postscript_suite.c](desk/program/postscript_suite/postscript_suite.c#L38) | GNU enscript 1.6.6 | Local PostScript writer |
| [image_suite.c](desk/program/image_suite/image_suite.c#L374) | jpegoptim 1.5.5 | Local image handling using stb codecs |

**Cleanup:** inventory provenance in the existing manifests and display it in help/catalogs. Prefer real upstream ports; otherwise label custom subsets by their actual implementation and supported behavior. Preserve genuine vendored-library notices. This report does not make a legal determination about those notices or versions.

### F10 — Tests certify appearance rather than the named operation

**P1 · Source-confirmed.** [Audio tests](tests/desk/kernel/worker.test.ts#L635) require only the `OggS` magic. [Archive tests](tests/desk/kernel/worker.test.ts#L656) check the 7z signature and roundtrip through the same custom writer/reader. [Rust/Java tests](tests/desk/kernel/worker.test.ts#L865) assert banners, miniature print examples and class magic. They therefore permit F03–F08 to remain green. The Rust stdin example even uses `String:new()` and a borrowed string shape that is not evidence of upstream Rust acceptance.

**Cleanup owner:** these existing tests. Replace misleading compatibility claims with negative cases and independently decoded/compiled fixtures. Retain valid kernel pipe/filesystem tests. **Done when:** fake package installs, invalid source, signature-only archives/PDFs and header-only audio fail meaningful tests. No broad WASM suite was run during this audit, and these source observations are not a claim about its current aggregate pass count.

## Duplicate and superseded implementations

### F11 — Retired Python/GCC paths remain production inputs

**P2 · Source-confirmed.** [worker.ts](desk/kernel/worker.ts#L4) dispatches to `start.runtime` before using the Emscripten loader/module. Both [Python](desk/program/python_suite/program.json) and [GCC](desk/program/gcc/program.json) select TS runtime adapters. Nevertheless, the old [Python C evaluator](desk/program/python_suite/python_suite.c) and [GCC C driver](desk/program/gcc/gcc.c) remain alongside them; [bundle.ts](engine/build/bundle.ts#L163) requires and publishes their WASM/source/loaders, and [launch](desk/kernel/wasm_host.ts#L508) compiles the nominal WASM before dispatching to the adapter that ignores it.

This is executable/download/build baggage, not just an archived reference file. The genuine Pyodide WASM and Clang WebC runtime are separate inputs and must remain.

**Cleanup:** make the existing image contract distinguish a runtime adapter from an Emscripten program. Remove the superseded evaluator/driver and unused nominal compilation requirements together with their artifact inventories, tests and packaging references. **Done when:** Python/Clang still work while the unused imitation artifacts are absent; there is one active implementation per declared behavior.

### F12 — The superseded custom Lua evaluator remains

**P2 · Source-confirmed.** [lang_suite.c](desk/program/lang_suite/lang_suite.c#L50) still contains Lua variables, expression evaluation, `cmd_lua` and Lua dispatch branches. Its [manifest](desk/program/lang_suite/program.json) exposes only Lisp/BASIC; [the real Lua manifest](desk/program/lua/program.json) and [build_extra.py](desk/program/common/build_extra.py#L29) select the upstream Lua build.

**Cleanup:** delete the superseded Lua implementation and misleading available-command/error text from the existing suite. Keep Lisp/BASIC's explicitly documented custom behavior. **Done when:** no old Lua parser/dispatcher remains and Lua tests exercise the upstream package.

### F13 — Build recipes still refer to the previous layout

**P2 · Source-confirmed.** [common/build.sh](desk/program/common/build.sh#L3) and [package.ts](desk/program/common/package.ts#L4) write/read `common/artifacts`; production bundling consumes `build/<package>`. [port.py](desk/program/common/port.py#L18) reads `common/htop_processes.c`, which is absent; the current file is [htop/htop_processes.c](desk/program/htop/htop_processes.c). The package script's `common/sources/group19/runtime` is also absent. [build_tcc_runtime.sh](desk/program/gcc/build_tcc_runtime.sh#L5) hardcodes `/home/jazo/tcc_build` and a removed artifacts layout.

**Cleanup owner:** existing `desk/program/common/` build tooling and the per-package recipes. Update paths in place and parameterize the build workspace; do not add a second “new” builder leaving these recipes advertised. The working [build_extra.py](desk/program/common/build_extra.py) pattern already writes the current output layout. **Done when:** a clean supported environment rebuilds to the manifest's declared files without developer-specific paths or restored secret local directories. No upstream downloads/toolchain rebuilds were attempted here.

### F14 — Three Base64 encoders despite one shared owner

**P2 · Exact body match.** `to_base64` in [cloud/api/server.ts](cloud/api/server.ts#L142) and [desk/host/host.ts](desk/host/host.ts#L41) has the same normalized body as [shared/protocol/codec.ts](shared/protocol/codec.ts#L14). The host also maintains a local decoder.

**Cleanup:** import the existing shared codec directly; delete local implementations and update tests/references. Keep trust-boundary error handling at callers. No new codec abstraction is needed.

### F15 — Identical source copies have separate maintenance paths

**P2 · Byte-for-byte comparison.** The following groups are identical at this revision:

- `cJSON.c` and `cJSON.h` each occur under seven program folders: `csv_json`, `csv_suite`, `ini_env_json`, `json2yaml`, `json_flatten`, `xml_suite`, `yq`.
- [atob/base64_helper.c](desk/program/atob/base64_helper.c) equals [btoa/base64_helper.c](desk/program/btoa/base64_helper.c).
- [shared/host/pty_shim.py](shared/host/pty_shim.py) equals [src/server/assets/pty_shim.py](src/server/assets/pty_shim.py).

**Cleanup:** keep one authoritative vendored source/build include location and generate package-local distribution copies where archives need them. Use the existing shared PTY source in asset packaging; update [link/main.ts](src/server/link/main.ts), [browser/main.ts](src/server/browser/main.ts) and build packaging references. Preserve licenses and complete corresponding-source archives. Static linking into independent WASMs is expected; seven manually maintained source copies are the cleanup target.

### F16 — The newer CMS recreates the browser ZIP writer

**P2 · Source-confirmed.** [cms_plugin.ts](desk/site/cms_plugin.ts#L20) adds another CRC table, ZIP local headers, central directory and end record. [zip_blob](desk/window/folder/files.ts#L34) already implements stored ZIPs for Files/collection downloads, with UTF-8 flags and size/count validation. The CMS copy omits those protections and has its own output-type convention. [cms_manager.ts](desk/site/cms_manager.ts#L206) calls the copy when creating starter plugins.

**Cleanup:** feed the starter text files as encoded entries to the existing ZIP owner and adapt the resulting Blob at the upload boundary. If the low-level archive writer needs a more neutral browser location, move it once and update Files, collections and CMS together. Do not keep two header/CRC engines. **Done when:** all browser ZIP creation uses one writer and its boundary tests.

### F17 — Runtime RPC, stream output and path handling are repeated

**P2 · Exact bodies plus source comparison.** [GCC adapter](desk/program/gcc/runtime.ts#L5) and [Python adapter](desk/program/python_suite/runtime.ts#L11) maintain their own shared-buffer request/reply machinery. Their `write_stdout`/`write_stderr` bodies match exactly. [worker_runtime.ts](desk/kernel/worker_runtime.ts#L14) has a third implementation of the same transport. GCC, [Python filesystem](desk/program/python_suite/filesystem.ts#L4), [kernel normalization](desk/kernel/wasm_host.ts#L72) and [local file paths](desk/fs/paths.ts) also reproduce related path rules.

**Cleanup:** reuse the current kernel RPC/I/O contract and `io_chunk`; factor actual common transport while preserving each adapter's errno and runtime-filesystem behavior. Keep native paths, URL parsing and virtual POSIX paths distinct. Do not import Node-only `shared/paths.ts` into browser code merely to remove text duplication. F27 demonstrates a concrete divergence caused by these separate paths.

### F18 — Compute identity selection has two identical policies

**P2 · Exact body match.** [default_current_id](desk/work/network.ts#L45) and [current_compute](desk/work/users.ts#L26) separately choose process environment, a global snapshot, session storage and a VFS fallback.

**Cleanup:** select one authoritative resolver under the existing compute/process boundary, pass it to consumers, and delete the duplicate. Preserve per-process identity rather than replacing it with whichever UI selection happens to be current. Test terminal routing and authentication changes once against that owner.

### F19 — Folder icon policy is copied

**P3 · Exact body match.** [opfs.ts icon_of](desk/fs/opfs.ts#L248) equals [folder.ts icon_of](desk/window/folder.ts#L19). Both read the same desk MIME table and fallback glyphs.

**Cleanup:** expose/reuse a single file-presentation helper at the existing browser layer. Keep MIME registry lookup in [shared/mime.ts](shared/mime.ts); do not add another extension-to-icon map.

### F20 — Work requests have a private bounded-JSON implementation

**P2 · Source-confirmed.** [read_json](cloud/api/work.ts#L51) implements streamed body limits, JSON decoding and object-shape checks separately from [bounded_json](shared/http/json.ts#L2). The private reader repeatedly reallocates/copies the accumulated body and uses different decoding behavior.

**Cleanup:** reuse `bounded_json(request, 12000)` with explicit adaptation for the existing error contract and chosen UTF-8 behavior. Preserve the route's authorization/CSRF checks. This finding concerns duplicated HTTP decoding, not the cryptographic design of Work.

### F21 — Three copies of virtual-account/system defaults

**P2 · Source-confirmed.** [seed_system](desk/fs/opfs.ts#L187), [computer_directory](desk/menu/computes/store.ts#L43) and [users fallback](desk/work/users.ts#L4) repeat passwd/group data. The first two also repeat OS-release/shell defaults. Independent writes are then wrapped in catch-all recovery; `computer_directory` can suppress a failed seed and return a root anyway.

**Cleanup:** keep one virtual-system definition and explicit per-compute/account overrides in the filesystem owner. Separate “file absent, initialize it” from “provider failed, surface it.” The constants are intentional virtual OS data, not automatically fake owner data; the violation is repeated policy and hidden initialization failure. **Done when:** all roots derive consistent defaults and permission/storage errors remain observable.

## Newer UI and plugin integration

### F22 — Parallel translation dictionaries bypass public configuration

**P2 · Source-confirmed.** [cms_manager.ts](desk/site/cms_manager.ts#L14) embeds complete English/Japanese dictionaries and chooses only those languages; its transport defaults to `lang: "en"`. [cms_settings.ts](desk/site/cms_settings.ts#L4) adds another bilingual label map. [shared/browser/text.ts](shared/browser/text.ts#L2) is sensibly reused by both browser hosts but still introduces another dictionary outside configured languages. Existing [Computes connection controls](desk/menu/computes.ts#L344) use literal English labels/errors.

**Cleanup owner:** the configured language dictionaries, the existing `text`/serialized-key mechanism in [engine/tags/desk.tsx](engine/tags/desk.tsx), and explicit injection for native/standalone contexts. Extend those facilities; avoid a growing collection of `language.startsWith("ja")` dictionaries. **Done when:** a configured third language and owner-edited labels reach the CMS/browser/Computes UI, and protocol language defaults derive from the active site's configuration.

### F23 — Built-in icon catalogs bypass theme fonts

**P2 · Source-confirmed.** [People](desk/menu/people.ts#L11), [Versions](desk/menu/version/icon.ts#L5), [dialog close](desk/site/dialog.ts#L4), [map node icons](desk/menu/map/node_icons.ts#L3) and [map toolbar paths](desk/menu/map/workspace.ts#L31) construct fixed SVG icon artwork. This conflicts with [the built-in glyph rule](docs/src/implementation-notes.md#browser-windows-and-themes). These are UI icons, not authored drawings or diagrams.

**Cleanup:** reuse serialized `state.data.icons`/theme glyphs and the existing icon registry. Add any actually missing token there, across themes and serialization. Remove the parallel path catalogs and the cached-font workaround after coverage is restored. Keep SVG for research figures, map geometry and other non-icon artwork.

### F24 — Plugin replacement is destructive and not reversible

**P1 · Executed in a DOM fixture; full browser acceptance still needed.** In [Extension_API.menu](desk/plugin/extensions.ts#L41), a plugin whose ID is `people` removes the built-in People tab and panel. Its cleanup removes only the new plugin elements. [Private-runtime unloading](desk/plugin/extensions.ts#L90) calls that cleanup on sign-out; it never restores the removed built-in nodes/controller. [init_people](desk/menu/people.ts#L7) does not recreate them in response to auth changes.

Observed with the actual `init_extensions` implementation and synthetic auth/transport: before mount there was one built-in tab and panel; after mount only the plugin tab/panel existed; after sign-out neither pair existed. The fixture used linkedom and no owner session or installed plugin.

**Cleanup owner:** the existing menu/extension lifecycle and `init_people`, preserving one live controller. Detach/restore the original contribution, or give replacement a reversible registration contract; avoid constructing a second unmanaged People controller. Remove the hardcoded destructive special case. **Done when:** install/load a private `people` plugin, sign out, unload/fail/reload the plugin and change routes; the appropriate built-in/plugin menu remains usable with no duplicate or missing nodes.

### F25 — Tool discovery has multiple conflicting sources of truth

**P2 · Inventory and source-confirmed.** There are 71 program manifests declaring 260 command entries and 259 distinct names; `tree` is declared by both BusyBox and the separate Tree package. [register_wasm](desk/kernel/wasm_host.ts#L39) silently replaces existing commands. [tools_catalog.c](desk/program/tools_catalog/tools_catalog.c#L20) maintains a manual subset of names/descriptions, while [shell.ts](desk/window/shell.ts#L12) overlays additional TS user/network commands. Only four manifests carry `source_url`; other provenance is scattered through recipes and [status.wasms.md](build/status.wasms.md). The published image type does not carry upstream/custom/simulation classification.

**Cleanup:** derive discoverable commands and provenance from the current registry/manifests, including builtins. Make intentional replacements such as standalone Tree explicit and validated, rather than accidental ordering. Add accurate implementation class, supported limits and recipe/source metadata; publish it in help/catalogs. Lack of a `source_url` alone is not proof that a package is fake. **Done when:** a new command/alias needs one declaration and collisions have a defined policy.

### F26 — MIME tables drift between runtime, serving and native tools

**P2 · Source-confirmed.** [shared/mime.ts](shared/mime.ts#L3) owns the broad MIME registry. [Static HTTP](src/action/serve/http.ts#L7) has an independent literal extension map. [net_tools.c](desk/program/net_tools/net_tools.c#L228) keeps another table, and [desks.ts](engine/load/desks.ts#L6) adds a separate format map. Transport-only entries/charsets and supported conversion subsets are legitimate differences; repeating the common extension policy by hand is the maintenance problem.

**Cleanup:** derive shared entries and generated C/browser projections from the existing MIME owner, with small explicit transport/conversion overrides. Preserve actual encoder capability gating; a MIME registry entry is not evidence of conversion support. **Done when:** changing a common extension/MIME pair cannot leave Files, terminal lookup and static serving inconsistent.

## Adapter correctness and dead code

### F27 — Compiler workspace translation loses information

**P1 · Source-confirmed.** [GCC runtime source/include preparation](desk/program/gcc/runtime.ts#L259) flattens every source to its basename, reads include directories only one level deep and suppresses failures. The `-I` parsing branches collect `inc_paths` but do not add the include argument to `extra_flags`; [compile_with_llvm](desk/program/gcc/service.ts#L106) can only rewrite include flags it receives. Its file dictionary then overwrites colliding guest paths. Whole-file reads/writes in the adapter are unchunked, unlike the existing `io_chunk` contract.

Consequences include two `src/*/main.c` inputs overwriting one another, lost nested headers and missing include search flags. These are adapter defects around a real compiler, not evidence that Clang itself is fake.

**Cleanup owner:** existing GCC runtime/service plus kernel filesystem/RPC helpers. Preserve normalized relative paths, recursively transfer the intended include scope, carry flags consistently, chunk I/O and surface errors. **Done when:** two sources sharing a basename, nested includes and files larger than the RPC payload compile correctly against the same visible workspace.

### F28 — Missing compiler output can still mean exit 0

**P1 · Source-confirmed.** [compile_with_llvm](desk/program/gcc/service.ts#L128) catches a failed read of the expected output and returns the compiler's original successful status with `outputBytes` absent. [run_program](desk/program/gcc/runtime.ts#L301) writes only when bytes are present, then still sends exit 0. That changes “could not retrieve the requested artifact” into a successful build.

**Cleanup:** preserve the failure at the service/runtime owner. Model output-producing modes separately from legitimately output-free modes such as preprocessing to stdout; do not blindly require a file for every possible flag. **Done when:** a requested output that cannot be retrieved produces a visible nonzero result, while intentional stdout-only commands retain their correct behavior. Any retained success fallback needs an adjacent `TEMPORARY-CHECKPOINT` with its removal condition.

### F29 — Confirmed dead functions survive their replacements

**P3 · Compiler-confirmed.** The ordinary typecheck passes, but the diagnostic run with unused checks identifies [bundle_js](engine/style/theme.ts#L132), superseded by [emit_theme_js](engine/style/theme.ts#L200), and [pick_folder](desk/fs/opfs.ts#L799), which has no caller. It also identifies stale state/imports around these files, plus newer unused imports in CMS/plugin code.

**Cleanup:** remove unreachable functions/state/imports in place and update references. Inspect diagnostics individually: JSX factory imports and intentional callback parameters are not automatically disposable, and an assigned promise can still start necessary work. Do not mass-delete everything from the diagnostic output.

### F30 — Stale developer instructions encourage recreating obsolete structure

**P3 · Source-confirmed.** [engine.md](docs/src/engine.md#L25) still presents a `deploy` CLI action, while [parser tests](tests/src/cli/parse.test.ts#L95) require that word to be rejected. Its serve row says the action always builds first, contrary to the current root README's existing-output behavior. [helper.md](docs/src/helper.md) still lists legacy flat module names for much of its table; the two previously corrected paths do not repair the rest. [status.wasms.md](build/status.wasms.md) describes old worker/service filenames, the superseded Lua evaluator and pip as a redirect despite F01.

**Cleanup owner:** those existing guides, using the registry/current imports as evidence. Consolidate command documentation around [cli.md](docs/src/cli.md) and correct misleading rows rather than appending another migration note. **Done when:** following the guide resolves to an actual current module/command and provenance statements match active dispatch.

### F31 — New feature scaffolding installs an empty client module

**P3 · Source-confirmed.** [starter_files](desk/site/cms_plugin.ts#L13) always declares `client="client.js"` and creates an empty component handler. [feature_page](desk/site/cms_manager.ts#L200) installs this package immediately. The build renderer already produces the static section; the client adds no behavior but becomes another shipped/loaded module.

**Cleanup:** omit the client declaration/file by default, adding it only when an actual enhancement is authored. A deliberately educational sample can stay a clearly labeled sample; it should not silently become every new feature's empty runtime. If a handler is specifically standing in for promised unfinished behavior, label it `TEMPORARY-CHECKPOINT` with that promise and removal condition.

## Central-file responsibilities: targeted extraction candidates

These are **review candidates**, not automatic violations inferred from line count. Retain one state/controller owner; move coherent behavior and update all references rather than adding alternate implementations.

| Current owner | Specific responsibility misplaced or overloaded | Existing destination/contracts to reuse | Completion check |
|---|---|---|---|
| [desk/index.ts](desk/index.ts), about 1,200 lines | Layout arithmetic, docking/tab dragging, resize gestures, lifecycle, global state and menu initialization share the entry module | `desk/window/` and existing window/group hooks; let the entry compose them | Preserve drag cancellation, focus, snapshots and SPA retention without importing a second state singleton |
| [desk/fs/opfs.ts](desk/fs/opfs.ts), about 1,700 lines | Provider/mount state, IndexedDB records, file action UI, forms, archive downloads, DOM tree rendering and drag/drop | `desk/fs/` for storage/operations; `desk/window/folder/` for existing presentation/drag behavior; menu-owned UI | One filesystem/action policy serves Files and folder windows; no copied view-specific mutation rules |
| [desk/menu/map/workspace.ts](desk/menu/map/workspace.ts), about 1,000 lines | Workspace orchestration embeds the toolbar SVG catalog, decoration/property forms and many gesture branches | Existing `geometry`, `selection`, `paint`, `text`, `storage`, `directory_storage`, `unsaved` modules | Extract specific toolbar/gesture owners while preserving guarded persistence and embedded research behavior |
| [engine/tags/expertise.tsx](engine/tags/expertise.tsx#L642) | Résumé sentence/bullet/section formatting and `render_resume` live in the main expertise renderer | Existing `engine/tags/print/` renderers, including `rirekisho.tsx`; keep expertise data projection explicit | Screen expertise and both print layouts retain identical published-data/language boundaries |

The smaller [src/main.ts](src/main.ts), [project_settings.ts](desk/menu/project_settings.ts) and browser data adapters are not problems merely because they add files. Small modules with a real boundary can reduce bloat.

## Known limitations and cases to preserve

### Existing checkpoints are useful; the simulations are mostly unmarked

Two source checkpoints were found in the scanned TS/C/shell/Python roots: [unverified generated tool indexing](engine/load/desk_tools.ts#L22), and [native picker compatibility](src/gui/host/views.ts#L89). Both state a reason/removal condition and link to tracking. Their presence is not itself a violation.

F01–F08's fabricated behavior is not marked at its source blocks. `REPORT.md` is an audit inventory, not a substitute for adjacent markers when those implementations are retained or modified. Remove resolved workarounds and markers together; do not merely hide them from grep. The 175 empty catch blocks counted by the normalized TS/JS search are **not 175 proven violations**: cleanup, aborted animation, absent optional storage, authentication denial and serial-queue recovery can be legitimate. F21 and F28 identify concrete error-masking concerns that need attention.

### CSP evaluation is acknowledged architectural debt

[Private plugin loading](desk/plugin/extensions.ts#L105) executes downloaded code with `new Function`. [Generated headers](engine/routes/_headers.tsx#L19) now permit JavaScript `unsafe-eval` globally. [COMPONENTS.md](COMPONENTS.md) explicitly records eliminating that allowance as missing work under the CSP objective. Therefore private plugins are not currently broken merely because they use evaluation, and this is not an undisclosed new defect.

Cleanup should reuse the existing [verified module loader](desk/plugin/script.ts), adapting delivery of authenticated private modules while preserving identity/access checks. Avoid globally weakening the CSP to support a narrowly needed plugin mechanism. Complete the recorded objective with real Worker/browser coverage; do not mark it accepted from a source-only change.

### Project collaboration/private-workspace gaps are recorded, not invented success

[Project-management scope](docs/feat/objects.md#project-management-priority) explicitly identifies remaining collaborative Files/Git, editable private desk, pipeline and repository/domain integration. Current private rendering in [project_view.ts](src/server/editor/project_view.ts) is a read-only paper, as documented. Do not replace that admission with a claim that an entire collaborative IDE exists, and do not treat its absence as justification to build a second project application.

The current [Overview identity lookup](desk/menu/overview.ts#L59) now reuses `project_id(desk)` and the site language dataset; the earlier raw `/projects/` pathname concern is resolved here. [Title visibility controls](desk/menu/project_settings.ts) reuse the settings transaction; [GUI browser records](src/gui/browser/records.ts) load the existing browser runtime owner instead of duplicating its store, and [native browser pages](src/gui/browser/page.ts) reuse the desk renderer. Preserve these reuse decisions.

### Not every custom or constant value is a placeholder

BusyBox, Pyodide, upstream Lua/QuickJS/TinyScheme/SQLite, and real FFmpeg/PDF libraries must not be deleted because other commands imitate upstream names. A custom utility with truthful limits, a supported runtime adapter, intentional virtual-system data, a user-facing placeholder attribute, a file named `.tmp`, or a synthetic test fixture is not automatically temporary bad code. Dependency/source hashes establish artifact identity, not upstream compatibility. Browser restrictions do not authorize false success.

## Cleanup order and acceptance

1. **Make failures truthful:** F01–F08 and F28. Stop reporting completed operations that did not occur. Use existing runtime owners; retain explicit unsupported errors until genuine behavior is available.
2. **Repair evidence:** F09–F10. Correct names/provenance and add independent negative/format tests before using green tests to justify further claims.
3. **Remove superseded paths:** F11–F13 and F29. Update manifests, artifact restoration/packaging, loader behavior, tests and docs in the same change; delete obsolete code instead of leaving v2 wrappers.
4. **Consolidate actual duplicates:** F14–F21 and F25–F26. Keep one source per codec, ZIP writer, transport, selection/default policy and registry; preserve cross-runtime boundaries and license/source delivery.
5. **Complete newer integration:** F22–F24 and F31, then the specific central-file extractions justified by tests. Restore reversible menu lifecycle and owner-configured language/theme behavior.
6. **Correct navigation guidance:** F30, and keep acknowledged component backlogs aligned with actual behavior.

Each cleanup plan should name the exact existing owner to modify, all callers/artifact consumers to update and a failure-oriented completion test. These findings do not authorize changing component vision, dropping supported behavior or marking human acceptance. Avoid a single sweeping rewrite.

## Verification performed

| Check | Current result |
|---|---|
| `node_modules\\.bin\\tsc.cmd --noEmit --pretty false` | Passed |
| `node --import tsx --test --test-name-pattern="component roots import only themselves and shared contracts" tests/layout.test.ts` | Passed: 1 test |
| Additional typecheck with `--noUnusedLocals --noUnusedParameters` | Exit 1 with unused-symbol diagnostics; selected dead functions verified in F29 |
| Current manifest/command inventory | 71 packages, 260 declarations, 259 distinct names, one duplicate name |
| Exact source-file comparison | Four duplicated file groups; C/header vendor groups have seven copies each |
| Normalized TS/JS named-function comparison | Five duplicate-body groups: Base64, folder icon, stdout, stderr, compute selection |
| Python-adapter probes | Three executed; fake installation/list/module behavior reproduced |
| Local WASM probes | Eight executed; each tested WASM matched its manifest hash; false successes reproduced below |
| Plugin replacement/sign-out DOM fixture | Executed against current `init_extensions`; built-in tab/panel not restored |
| Markdown paths/line references and `git diff --check` | Checked before delivery |

| Probe | Actual result |
|---|---|
| `pip install jazu-audit-package-does-not-exist` | Success transcript, invented wheel/version, exit 0, no filesystem RPC |
| `pip list` | Fixed pip/setuptools/wheel strings |
| `python -m pip install jazu-audit-package-does-not-exist` | Version text and exit 0 |
| `cargo check` without a Cargo project | Fixed “Checking/Finished” messages; exit 0 |
| `rustc /bad.rs -o /bad.out` with non-Rust text | 35-byte shell wrapper; exit 0 |
| `javac /Bad.java` with non-Java text | 234-byte class template; exit 0 |
| `qpdf --check /bad.pdf` with a PDF prefix and arbitrary text | Fixed no-errors result, including the wrong PDF version; exit 0 |
| `7z t /bad.7z` with the 6-byte signature plus 26 zero bytes | “Everything is Ok”; exit 0 |
| `opusdec /bad.opus /out.wav` with `OggS` plus zeros | 192,044-byte silent WAV; exit 0 |
| `opusenc` on a short nonzero PCM WAV | 47-byte header-only output; exit 0 |
| `oggenc` on the same WAV | 58-byte header-only output; exit 0 |

WASM probes instantiated existing loaders with `noInitialRun`, supplied current `wasmBinary` and a minimal `jazu` context, wrote synthetic inputs only into the module's MEMFS, called `callMain`, and inspected MEMFS output bytes. Python probes called the existing `run_program` with empty descriptors and captured diagnostic/exit messages. Thus these results establish current adapter/artifact behavior; they do not claim that a full browser shell or clean upstream rebuild was exercised.

Not run: full unit/content/build suites, Playwright/Electron acceptance, clean Emscripten rebuilds, deployed-service checks, external upstream comparisons, a comprehensive security review, or manual verification of all 259 command names. No packages were installed, deployments performed, owner data modified or source implementations fixed. The report's unresolved findings remain work, regardless of the passing typecheck/import test.

## Appendix: complete current program-manifest inventory

This inventory covers every current `desk/program/*/program.json`. It identifies which families need provenance/compatibility attention without labeling every custom utility fake. `Pinned upstream recipe` means the inspected local recipe declares pinned upstream sources; it is not a fresh independent upstream rebuild. `Declared port` means upstream identity is recorded in local source/status/manifest material, with rebuild/compatibility not independently verified here. `Custom` means a local implementation, whose naming must remain truthful. See F09 for explicit false identity findings.

| Manifest | Declared commands | Implementation / cleanup status |
|---|---|---|
| [atob](desk/program/atob/program.json) | `atob` | Local utility/port; no specific false-success finding established |
| [audio_suite](desk/program/audio_suite/program.json) | `sox`, `soxi`, `oggdec`, `oggenc`, `opusdec`, `opusenc` | Custom + simulated codecs; F05, F06, F09 |
| [banner](desk/program/banner/program.json) | `banner`, `banner-js` | Local utility/port; no specific false-success finding established |
| [bchunk](desk/program/bchunk/program.json) | `bchunk` | Declared port; independent clean rebuild not checked |
| [bin2iso](desk/program/bin2iso/program.json) | `bin2iso` | Declared port; independent clean rebuild not checked |
| [btoa](desk/program/btoa/program.json) | `btoa` | Local utility/port; no specific false-success finding established |
| [busybox](desk/program/busybox/program.json) | `ash`, `awk`, `base32`, `base64`, `basename`, `bc`, `bunzip2`, `bzcat`, `cal`, `cat`, `chmod`, `cksum`, `clear`, `cmp`, `comm`, `cp`, `crc32`, `cut`, `date`, `dc`, `df`, `diff`, `dirname`, `dos2unix`, `du`, `echo`, `egrep`, `env`, `expand`, `expr`, `factor`, `false`, `fgrep`, `find`, `fold`, `grep`, `gunzip`, `gzip`, `head`, `hexdump`, `hostname`, `id`, `kill`, `ln`, `ls`, `md5sum`, `mkdir`, `mktemp`, `mv`, `nl`, `od`, `paste`, `printenv`, `printf`, `ps`, `pwd`, `readlink`, `realpath`, `rev`, `rm`, `rmdir`, `sed`, `seq`, `sh`, `sha1sum`, `sha256sum`, `sha3sum`, `sha512sum`, `shuf`, `sleep`, `sort`, `split`, `stat`, `strings`, `tac`, `tail`, `tar`, `tee`, `test`, `timeout`, `touch`, `tr`, `tree`, `true`, `truncate`, `uname`, `unexpand`, `uniq`, `unix2dos`, `unzip`, `wc`, `which`, `whoami`, `xargs`, `xxd`, `yes`, `zcat` | Pinned upstream recipe; see F13 for legacy builder paths |
| [caesar](desk/program/caesar/program.json) | `caesar` | Local utility/port; no specific false-success finding established |
| [casing_tools](desk/program/casing_tools/program.json) | `title-case`, `titlecase`, `camel-case`, `camelcase`, `snake-case`, `snakecase`, `kebab-case`, `kebabcase`, `slugify` | Local utility/port; no specific false-success finding established |
| [color_tools](desk/program/color_tools/program.json) | `hex2rgb`, `rgb2hex`, `color-mix` | Local utility/port; no specific false-success finding established |
| [csv_json](desk/program/csv_json/program.json) | `csv2json`, `json2csv`, `tsv2json`, `json2tsv` | Local utility/port; no specific false-success finding established |
| [csv_suite](desk/program/csv_suite/program.json) | `csvsql`, `csvformat`, `xlsx2csv`, `csvjson`, `in2csv` | Custom CSV/SQL/XLSX-named subset; compatibility not independently tested |
| [cwebp](desk/program/cwebp/program.json) | `cwebp` | Declared port; independent clean rebuild not checked |
| [date_units](desk/program/date_units/program.json) | `date-diff`, `bytes-human`, `temp`, `unit` | Local utility/port; no specific false-success finding established |
| [disk_archive_suite](desk/program/disk_archive_suite/program.json) | `iat`, `7z`, `p7zip` | Custom private archive format; F07 |
| [doc_suite](desk/program/doc_suite/program.json) | `antiword`, `docx2txt`, `odt2txt` | Custom document subset; F09 |
| [dwebp](desk/program/dwebp/program.json) | `dwebp` | Declared port; independent clean rebuild not checked |
| [encoding_suite](desk/program/encoding_suite/program.json) | `iconv`, `recode` | Local utility/port; no specific false-success finding established |
| [exec_suite](desk/program/exec_suite/program.json) | `box86`, `linux-exec`, `box64`, `linux64-exec`, `wine`, `win-exec` | Custom CPU/PE interpreters; F09 |
| [fastfetch](desk/program/fastfetch/program.json) | `fastfetch` | Pinned upstream recipe; see F13 for legacy builder paths |
| [file_analysis](desk/program/file_analysis/program.json) | `entropy`, `detect-encoding`, `file-info` | Local utility/port; no specific false-success finding established |
| [flac](desk/program/flac/program.json) | `flac` | Declared port; independent clean rebuild not checked |
| [gcc](desk/program/gcc/program.json) | `gcc`, `g++`, `cpp`, `clang`, `clang++` | Runtime adapter + superseded C driver; F09, F11, F27, F28 |
| [htmlencode](desk/program/htmlencode/program.json) | `htmlencode`, `htmldecode` | Local utility/port; no specific false-success finding established |
| [htop](desk/program/htop/program.json) | `htop` | Pinned upstream recipe; see F13 for legacy builder paths |
| [image_suite](desk/program/image_suite/program.json) | `pngtopnm`, `pnmtopng`, `jpegtopnm`, `pnmtojpeg`, `jpegoptim` | Custom stb-based tools; F09 |
| [image_tools](desk/program/image_tools/program.json) | `imgconvert`, `identify`, `png2jpg`, `jpg2png`, `bmp2png`, `png2bmp` | Custom frontend over vendored stb codecs |
| [ini_env_json](desk/program/ini_env_json/program.json) | `ini2json`, `env2json`, `json2env` | Local utility/port; no specific false-success finding established |
| [jq](desk/program/jq/program.json) | `jq` | Pinned upstream recipe; see F13 for legacy builder paths |
| [json2yaml](desk/program/json2yaml/program.json) | `json2yaml` | Local utility/port; no specific false-success finding established |
| [json_flatten](desk/program/json_flatten/program.json) | `json-flatten` | Local utility/port; no specific false-success finding established |
| [jvm_suite](desk/program/jvm_suite/program.json) | `java`, `javac` | Custom class generator/interpreter; F04, F09 |
| [lame](desk/program/lame/program.json) | `lame` | Declared port; independent clean rebuild not checked |
| [lang_suite](desk/program/lang_suite/program.json) | `lisp`, `basic` | Custom Lisp/BASIC; retired Lua code F12 |
| [linux_suite](desk/program/linux_suite/program.json) | `file`, `readelf` | Local utility/port; no specific false-success finding established |
| [lua](desk/program/lua/program.json) | `lua`, `lua5.4` | Pinned upstream recipe; see F13 for legacy builder paths |
| [make](desk/program/make/program.json) | `make` | Custom Make parser with GNU banner; F09 |
| [markup_tools](desk/program/markup_tools/program.json) | `md2html`, `html2text` | Local utility/port; no specific false-success finding established |
| [math_suite](desk/program/math_suite/program.json) | `fib`, `fibonacci`, `gcd`, `lcm`, `stats`, `matrix` | Local utility/port; no specific false-success finding established |
| [metaflac](desk/program/metaflac/program.json) | `metaflac` | Declared port; independent clean rebuild not checked |
| [mkbitmap](desk/program/mkbitmap/program.json) | `mkbitmap` | Declared port; independent clean rebuild not checked |
| [morse](desk/program/morse/program.json) | `morse` | Local utility/port; no specific false-success finding established |
| [net_tools](desk/program/net_tools/program.json) | `url-parse`, `http-status`, `mime-type` | Local utility/port; no specific false-success finding established |
| [numbase](desk/program/numbase/program.json) | `numbase`, `dec2bin`, `dec2hex`, `dec2oct`, `hex2dec` | Local utility/port; no specific false-success finding established |
| [optipng](desk/program/optipng/program.json) | `optipng` | Declared port; independent clean rebuild not checked |
| [pdf_suite](desk/program/pdf_suite/program.json) | `pdfinfo`, `pdftotext`, `pdfimages`, `img2pdf`, `qpdf` | Custom PDF scanners/writers; F08, F09 |
| [perl_suite](desk/program/perl_suite/program.json) | `perl` | Custom evaluator with Perl banner; F09 |
| [postscript_suite](desk/program/postscript_suite/program.json) | `enscript`, `a2ps` | Custom PostScript writer; F09 |
| [potrace](desk/program/potrace/program.json) | `potrace` | Declared port; independent clean rebuild not checked |
| [pwgen](desk/program/pwgen/program.json) | `pwgen` | Declared port; independent clean rebuild not checked |
| [python_suite](desk/program/python_suite/program.json) | `python`, `python3`, `pip`, `venv` | Genuine Pyodide adapter + simulated pip/venv + retired C evaluator; F01, F02, F11 |
| [qr](desk/program/qr/program.json) | `qr` | Local utility/port; no specific false-success finding established |
| [quickjs](desk/program/quickjs/program.json) | `qjs`, `js` | Pinned upstream recipe; see F13 for legacy builder paths |
| [random_bytes](desk/program/random_bytes/program.json) | `random-bytes` | Local utility/port; no specific false-success finding established |
| [rot13](desk/program/rot13/program.json) | `rot13` | Local utility/port; no specific false-success finding established |
| [rust_suite](desk/program/rust_suite/program.json) | `rustc`, `rust-runner`, `cargo` | Custom evaluator/wrapper; F03, F09 |
| [scheme](desk/program/scheme/program.json) | `scheme`, `tinyscheme` | Pinned upstream recipe; see F13 for legacy builder paths |
| [sha384sum](desk/program/sha384sum/program.json) | `sha384sum` | Vendored/local checksum implementation; no cryptanalytic assessment |
| [sqlite3](desk/program/sqlite3/program.json) | `sqlite3` | Pinned upstream recipe; concurrency limits documented |
| [string_helpers](desk/program/string_helpers/program.json) | `escape-string`, `unescape-string`, `count-tokens` | Local utility/port; no specific false-success finding established |
| [tcc](desk/program/tcc/program.json) | `tcc`, `cc` | Pinned upstream recipe; see F13 for legacy builder paths |
| [text_gen](desk/program/text_gen/program.json) | `lorem`, `str-repeat` | Local utility/port; no specific false-success finding established |
| [text_stats](desk/program/text_stats/program.json) | `count-chars`, `charfreq` | Local utility/port; no specific false-success finding established |
| [tools_catalog](desk/program/tools_catalog/program.json) | `tools` | Custom manually maintained registry; F25 |
| [tree](desk/program/tree/program.json) | `tree` | Declared port; independent clean rebuild not checked |
| [urlencode](desk/program/urlencode/program.json) | `urlencode`, `urldecode` | Local utility/port; no specific false-success finding established |
| [uuid_token](desk/program/uuid_token/program.json) | `uuidgen`, `uuidgen-js`, `nanoid` | Local utility/port; no specific false-success finding established |
| [word_games](desk/program/word_games/program.json) | `pig-latin`, `anagram`, `palindrome` | Local utility/port; no specific false-success finding established |
| [x86_64-tcc](desk/program/x86_64-tcc/program.json) | `x86_64-tcc` | Declared port; independent clean rebuild not checked |
| [xml_suite](desk/program/xml_suite/program.json) | `xmlstarlet`, `xq` | Custom XML/query subset; compatibility not independently tested |
| [yq](desk/program/yq/program.json) | `yq` | Custom YAML/JSON subset; compatibility not independently tested |
