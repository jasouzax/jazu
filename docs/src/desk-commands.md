# Desk command guide

Open `/desk`, create a window, and choose **Open terminal**. These commands run
locally in browser Web Workers; visitors do not install Linux or upload their
working files. A browser supporting cross-origin isolation and SharedArrayBuffer
is required. Tools load on first use. Use `tools`, `tools search Images`, or
`tools search Languages` to find commands. Most commands provide `--help`.

The `git` command is a browser library port operating on the same kernel filesystem. Local commands include `git init`, `git status`, `git add .`, `git commit -m MESSAGE`, `git log`, `git branch NAME`, `git checkout NAME` and `git config KEY VALUE`. Set `user.name` and `user.email` before committing. Remote transport and unsupported options return errors. The Versions menu can inspect the resulting repository.

The terminal and file windows share the same filesystem. Save work in
`/home/user` to retain it across reloads using browser storage (or a connected
folder). `/tmp` is temporary. Browser storage can be cleared by the visitor or
browser; use the file manager's Download action for backups.

Python resolves scripts against the terminal working directory and shares workspace files with Files and the shell, including mounted project repositories. `open()`, local imports, writes, directory changes and binary I/O use the kernel filesystem. CPython retains its own library and device directories; `/jazu` provides an explicit view of the complete shared filesystem when a runtime library path overlaps a shared path.

`pip`, `pip3`, `venv`, `python -m pip` and `python -m venv` return a nonzero
unsupported error. This runtime does not offer persistent pip package management
or isolated CPython virtual environments. It never reports a simulated download,
package inventory or environment creation. Python version output comes from the
loaded interpreter.

Python and Clang use runtime-adapter manifests. Their former C frontend sources,
nominal WASMs and unused loaders are removed. `build_extra.py gcc python_suite`
packages the current TS adapter sources/licenses; it does not build replacement
interpreters or compilers. Genuine Pyodide and Clang WebC assets remain separate
required inputs.

`gcc`, `g++`, `cpp`, `clang` and `clang++` use the Wasmer Clang backend for WASM;
these aliases do not identify a GCC installation. Version and search-path queries
come from that backend. No-input `-v` requests its version; compilation `-v`
forwards verbose compiler output. Source paths and `-I` directory paths survive
sandbox mapping; source-adjacent and explicit include trees supply common header
extensions (`h`, `hh`, `hpp`, `hxx`, `inc`, `inl`, `tcc`). Headers with other names,
quoted includes outside these trees, forced includes and additional include flag
families still require adapter work. Inputs and outputs use bounded kernel I/O;
missing expected output fails. `-E` defaults to stdout; `-fsyntax-only` needs no
artifact. The existing x86-64 route continues through TinyCC.

## Languages

| Commands | Runtime | Examples |
| --- | --- | --- |
| `qjs`, `js` | Upstream QuickJS 2025-09-13, with a small Desk CLI | `qjs -e 'print([1,2,3].map(x => x * 2))'`; `qjs app.mjs` |
| `lua`, `lua5.4` | Upstream Lua 5.4.8, replacing the limited `lua` evaluator | `lua -e 'local t={20,22}; print(t[1]+t[2])'`; `lua app.lua` |
| `scheme`, `tinyscheme` | Upstream TinyScheme 1.42 with its standard `init.scm` | `scheme -e '(display (map (lambda (x) (* x x)) (quote (1 2 3)))) (newline)'`; `scheme app.scm` |
| `python`, `python3` | Existing Pyodide runtime | `python3 -c 'print(sum(range(10)))'` |

QuickJS supports JavaScript expressions, functions, classes, regular expressions,
BigInt, promises, and local ES modules. Files ending in `.mjs` use module mode;
`-m` selects it explicitly. Use `-e CODE`, a script filename, or `-`/no filename
to read source from stdin. Available globals are `print`, `console.log`,
`scriptArgs`, `readFile(path)` and `writeFile(path, text)`. File IO is UTF-8 text.
Arguments include the script name as `scriptArgs[0]`. Unhandled JavaScript errors
and promise rejections exit unsuccessfully. This CLI has no Node.js APIs,
browser DOM, timers, network loader, or npm package resolution. Local imports
resolve relative to their importing module.

Lua includes its standard libraries; native dynamic modules and OS facilities
depend on browser kernel support. Scheme accepts `-e CODE`, a script file, or
stdin. Its initialization library is embedded so it needs no installed files.
The older `lisp` and `basic` commands remain compact custom language subsets.
Existing `rustc`, `cargo`, `java`, `javac` and `perl` commands also have custom
implementations and should not be assumed to match a full upstream toolchain.

```sh
printf 'print(6 * 7)\n' | lua -
printf 'console.log(JSON.stringify({answer: 42}))\n' | qjs -
qjs -e 'writeFile("answer.txt", String(6 * 7))'
cat answer.txt
```

## SQLite

`sqlite3` is the upstream SQLite 3.50.4 command shell, including SQL, JSON
functions, FTS5, R-tree indexes, dot commands and CSV/JSON output modes.

```sh
sqlite3 notes.db 'create table notes(id integer primary key, body text);'
sqlite3 notes.db "insert into notes(body) values('Hello from Desk');"
sqlite3 -json notes.db 'select * from notes;'
printf 'select 20 + 22;\n' | sqlite3
sqlite3 :memory: 'select json_array(1,2,3);'
```

Databases under `/home/user` persist and can be downloaded as ordinary SQLite
files. This browser build disables extension loading, threading and WAL. Use
database files sequentially: cross-worker database locking is not implemented.
Avoid opening the same database in multiple terminals at once.

## PDF structure and archives

`qpdf` runs upstream QPDF 12.4.4, including real syntax/stream checks,
compressed object streams, page selection and rewriting. It uses QPDF's native
crypto provider and the Emscripten zlib/JPEG ports. A PDF signature alone is
insufficient for `--check`; parse and stream errors produce a nonzero status.

```sh
qpdf --check input.pdf
qpdf --show-npages input.pdf
qpdf input.pdf selected.pdf --pages . 3,1 --
7z a archive.7z documents
7z t archive.7z
7z x archive.7z -oextracted
```

`7z`, `7za` and `p7zip` select upstream 7-Zip 26.06's standalone `7za`
variant. All aliases use the 7-Zip CLI syntax; `p7zip` is not the historical
gzip-like shell wrapper. This single-threaded build includes upstream 7z, ZIP,
TAR, gzip, bzip2 and XZ handlers; it does not include the full `7zz` format set
or RAR support. Memory is limited by the browser WASM heap. Archive paths and
extraction destinations follow upstream behavior, and corrupt compressed data
fails integrity testing. The old private signature-only container is removed.

The remaining `pdfinfo`, `pdftotext`, `pdfimages`, `img2pdf` and `iat` commands
are separate custom subsets; the genuine QPDF/7-Zip builds do not establish
their upstream compatibility.

## Audio tools

`opusenc` and `opusdec` are upstream opus-tools 0.2, linked with Opus 1.6.1,
libopusenc 0.3 and opusfile 0.12. `oggenc` and `oggdec` are upstream vorbis-tools
1.4.3 with libvorbis 1.3.7. Both use libogg 1.3.6. Each executable has its own
manifest and runs through the existing worker ABI. The source and dependency
archives, licenses and exact build recipe ship with the published artifacts.

These builds support local filesystem/pipe input and output. Optional FLAC input,
HTTP fetching and direct sound-device playback are disabled; provide WAV input
and explicit output paths for portable use. Encoder quality/options and format
validation belong to the upstream CLIs.

`sox` and `soxi` remain **JAZU WAV tools**, a custom PCM16 inspection, synthesis and
transform subset. They do not claim an upstream SoX version. WAV metadata/chunks
must be complete, with nonzero channels/rate and whole PCM frames.

```sh
sox -n /home/user/tone.wav synth 0.137 sine 440
opusenc /home/user/tone.wav /home/user/tone.opus
opusdec /home/user/tone.opus /home/user/decoded.wav
oggenc /home/user/tone.wav -o /home/user/tone.ogg
oggdec /home/user/tone.ogg -o /home/user/decoded-vorbis.wav
```

## Image tools

`imgconvert` decodes real image bytes with stb codecs and writes PNG, JPEG, BMP
or TGA. Inputs include PNG, JPEG, BMP, TGA, GIF, PSD, HDR and binary PGM/PPM,
subject to stb support. Animated inputs produce their first frame.
`identify INPUT` prints dimensions and channel count.

```sh
imgconvert photo.jpg photo.png
imgconvert --resize 640x480 --rotate 90 photo.png rotated.png
imgconvert --crop 200x100+10+20 --flip horizontal --grayscale photo.png crop.png
imgconvert --quality 85 photo.png photo.jpg
cat photo.png | imgconvert --format bmp - - > photo.bmp
png2jpg photo.png photo.jpg
jpg2png photo.jpg photo.png
bmp2png photo.bmp photo.png
png2bmp photo.png photo.bmp
identify photo.png
```

Options apply in order: crop, resize, rotation, flip, grayscale. Resize uses
exact positive `WIDTHxHEIGHT` dimensions and nearest-neighbor sampling. Crops
use `WIDTHxHEIGHT+X+Y` and must remain inside the source. Rotation is clockwise
90, 180 or 270 degrees. Flip accepts `horizontal` or `vertical`. JPEG quality
is an integer from 1 through 100 (default 90); transparency is composited on
white. Other outputs preserve alpha where the format supports it.

Use `-` for stdin/stdout; specify `--format` for output without a recognized
extension. Aliases select their output format by default and accept the same
options. Invalid options, undecodable images, out-of-bounds crops and failed
writes return a nonzero exit status. Input is limited to 128 MiB and decoded
images/output to 40 million pixels. Large images may exceed available browser
memory. Existing `cwebp`, `dwebp`, `optipng` and `potrace` remain available for
WebP conversion, PNG optimization and vector tracing.

## Rebuilding these packages

With Python 3.12+ and Emscripten **4.0.20** activated on Linux/WSL:

```sh
source "$HOME/.cache/jazu/emsdk/emsdk_env.sh"
python3 desk/program/common/build_extra.py
# Or select packages:
python3 desk/program/common/build_extra.py quickjs image_tools tools_catalog
python3 desk/program/common/build_extra.py audio_suite opusenc opusdec oggenc oggdec
python3 desk/program/common/build_extra.py qpdf sevenzip pdf_suite disk_archive_suite
npm run pkgbuild
npm run make
```

BusyBox uses `bash desk/program/busybox/build.sh` with the same pinned SDK.
`JAZU_DESK_BUILD` selects its work cache; generated loader/WASM, applet inventory,
configuration, upstream source and license go to `build/busybox`. Packaging updates
its manifest hash and commands from the compiled `--list` output. Named-user group
queries read `/etc/group`; hostname mutation has no browser kernel operation and
fails explicitly. Undefined symbols fail the build.

The existing common recipe builds Fastfetch, htop (with ncurses), TinyCC and jq:

```sh
bash desk/program/common/build.sh all
# Rebuild one after a complete build, retaining the other outputs:
bash desk/program/common/build.sh jq
```

It pins Emscripten 4.0.20, verifies upstream source hashes, writes the same
`build/<package>` layout and updates manifest integrity hashes. It also needs
CMake, Autoconf/Automake, Libtool, make, curl, tar and a native C compiler.
`JAZU_EMSDK` selects the SDK; `JAZU_PROGRAM_BUILD` selects its work cache.
Missing compiled outputs or TinyCC runtime inputs fail packaging. Link errors
are not suppressed as undefined-symbol warnings.

TinyCC's existing target runtime helper is
`desk/program/tcc/build_runtime.sh`; `JAZU_TCC_RUNTIME_BUILD` selects its separate
cache. It reads the verified `build/tcc/tcc-source.tar.bz2` and writes the
TinyCC-owned `runtime/` inputs. These include a small custom i386 runtime and
pre-existing x86-64 snapshots, not a complete reproducible native Linux sysroot.
The helper is separate from the WASM compiler build and does not rebuild every
snapshot. The common packager includes these inputs, its port files and licenses.

Audio CLI builds also need Autoconf/Automake, Libtool, make, a native C compiler
and pkg-config. `JAZU_PROGRAM_BUILD` selects a build cache outside the checkout
(use the Ubuntu filesystem for faster WSL builds); outputs still go to `build/`.
QPDF also needs CMake, and unpacking the pinned 7-Zip source needs a native `7z`.
The worker interoperability tests require native QPDF, 7-Zip and FFmpeg
(available through WSL Ubuntu on Windows).

The build script downloads pinned upstream archives, checks SHA-256 before
extracting, builds the shared worker ABI, and writes `build/<package>` loaders,
WASM, declarations, licenses and source archives. It updates each checked-in
`desk/program/<package>/program.json` integrity hash. Build outputs are ignored,
like other Desk program artifacts, and must be restored or rebuilt before the
site build. The site automatically discovers program manifests; the existing
shared worker runs every new executable. Upstream source archives and separate
CLI/build port archives are published under `/assets/wasm/` with licenses.

Program manifests own command aliases. BusyBox's manifest is refreshed from its
compiled applet inventory; the bundler reads that manifest rather than a second
command list. A deliberate replacement declares `replaces: { "command": "image-id" }`
in the replacing manifest. Tree replaces BusyBox's `tree` explicitly. The shared
`command_owners` contract validates the published set and runtime registration:
unacknowledged collisions, cycles, invalid aliases and missing published targets
fail; filesystem enumeration order does not choose the winner. Failed registration
leaves the live tables unchanged. Existing TypeScript account/network overlays
and the manually authored `tools` catalog remain separate work under REPORT F25.

Local C packages declare `build.sources` and optional `build.headers`/`build.flags`
in their existing manifests. The recipe reads those declarations and preserves
the manifest's commands/version. cJSON has one source owner under
`desk/program/common/cjson`; dependency files and notices accompany each source
archive. The existing `atob` package supplies both `atob` and `btoa`, using bounded
stdio buffers for persistent browser files.

`mime-type` is generated from `shared/mime.ts`; unknown extensions fail rather
than reporting success. `program_mime.ts` emits the C header during the existing
`net_tools` build, and the source archive includes that projection, its generator
and the canonical registry. HTTP assets share the registry through
`shared/http/assets.ts`: physical suffixes select transport types, selected text
types add UTF-8, and semantic compound names such as `*.auto.js` still travel as
JavaScript. Conversion routes retain their explicit supported-format lists.

Verify with `npm run types`, the kernel worker tests, and the additional
executables test in `tests/desk_programs.spec.ts` (real browser, persistent files,
pixel colors and reloads). The browser environment provides a Linux-like
userland, not a complete Linux OS or compatibility with every native executable.
