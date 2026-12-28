#!/usr/bin/env python3
"""Rebuild Desk's upstream tools and the explicitly scoped custom command suites.

Run with Emscripten 4.0.20 activated. Sources are pinned and verified before use.
Outputs follow the existing build/<package> contract; manifests pin the WASM hash.
"""
import hashlib
import json
import os
import shlex
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[3]
WORK = Path(os.environ.get("JAZU_PROGRAM_BUILD", ROOT / ".cache" / "desk-extra")).resolve()
FLAGS = ["-Os", "-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sEXPORT_NAME=createProgram",
         "-sINVOKE_RUN=0", "-sEXIT_RUNTIME=0", "-sALLOW_MEMORY_GROWTH=1",
         "-sFORCE_FILESYSTEM=1", "-sENVIRONMENT=web,worker", "-sSTACK_SIZE=1048576",
         "-sINITIAL_MEMORY=16777216",
         "-sEXPORTED_RUNTIME_METHODS=callMain,FS,ENV,TTY,PIPEFS,stackSave,stackRestore",
         "-sEXPORTED_FUNCTIONS=_main,_emscripten_resize_heap"]
PACKAGES = {
    "scheme": ("1.42", ["scheme", "tinyscheme"], "https://downloads.sourceforge.net/project/tinyscheme/tinyscheme/tinyscheme-1.42/tinyscheme-1.42.tar.gz",
               "17b0b1bffd22f3d49d5833e22a120b339039d2cfda0b46d6fc51dd2f01b407ad", "tinyscheme-1.42", "tar.gz"),
    "lua": ("5.4.8", ["lua", "lua5.4"], "https://www.lua.org/ftp/lua-5.4.8.tar.gz",
            "4f18ddae154e793e46eeab727c59ef1c0c0c2b744e7b94219710d76f530629ae", "lua-5.4.8", "tar.gz"),
    "quickjs": ("2025-09-13", ["qjs", "js"], "https://bellard.org/quickjs/quickjs-2025-09-13-2.tar.xz",
                "996c6b5018fc955ad4d06426d0e9cb713685a00c825aa5c0418bd53f7df8b0b4", "quickjs-2025-09-13", "tar.xz"),
    "sqlite3": ("3.50.4", ["sqlite3"], "https://sqlite.org/2025/sqlite-amalgamation-3500400.zip",
                "1d3049dd0f830a025a53105fc79fd2ab9431aea99e137809d064d8ee8356b032", "sqlite-amalgamation-3500400", "zip"),
    "image_tools": ("1.0.0", ["imgconvert", "identify", "png2jpg", "jpg2png", "bmp2png", "png2bmp"], None, None, None, "tar.gz"),
    "tools_catalog": ("1.1.0", ["tools"], None, None, None, "tar.gz"),
    "qpdf": ("12.4.4", ["qpdf"], "https://github.com/qpdf/qpdf/releases/download/v12.4.4/qpdf-12.4.4.tar.gz",
             "a01a144904e591f075ffb9e9e559efb52996279badd88ac46d662d3bbc5e36ef", "qpdf-12.4.4", "tar.gz"),
    "sevenzip": ("26.06", ["7z", "7za", "p7zip"], "https://github.com/ip7z/7zip/releases/download/26.06/7z2606-src.7z",
                 "e0364d39e8208557d939472c9a12d02ed1c12f45ca402e3b408bcaa63b36dd93", "7zip-26.06", "7z"),
    "pdf_suite": ("1.1.0", ["pdfinfo", "pdftotext", "pdfimages", "img2pdf"], None, None, None, "tar.gz"),
    "disk_archive_suite": ("1.1.0", ["iat"], None, None, None, "tar.gz"),
    "lang_suite": ("1.1.0", ["lisp", "basic"], None, None, None, "tar.gz"),
}


# Upstream CLI sources and dependencies, verified against Xiph release checksums.
# Dependencies are distributed alongside each CLI's build recipe in its port archive.
AUDIO_RELEASES = {
    "libogg": ("1.3.6", "ogg", "83e6704730683d004d20e21b8f7f55dcb3383cdf84c0daedf30bde175f774638"),
    "libvorbis": ("1.3.7", "vorbis", "0e982409a9c3fc82ee06e08205b1355e5c6aa4c36bca58146ef399621b0ce5ab"),
    "opus": ("1.6.1", "opus", "6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1"),
    "libopusenc": ("0.3", "opus", "f616d3aff9b2034547894ccb8ab56c36cf1a4acb0d922c5d7119f97bbe58642c"),
    "opusfile": ("0.12", "opus", "118d8601c12dd6a44f52423e68ca9083cc9f2bfe72da7a8c1acb22a80ae3550b"),
    "opus-tools": ("0.2", "opus", "b4e56cb00d3e509acfba9a9b627ffd8273b876b4e2408642259f6da28fa0ff86"),
    "vorbis-tools": ("1.4.3", "vorbis", "a1fe3ddc6777bdcebf6b797e7edfe0437954b24756ffcc8c6b816b63e0460dde"),
}
AUDIO_PROGRAMS = {"opusenc": ("opus-tools", "opusenc"), "opusdec": ("opus-tools", "opusdec"),
                  "oggenc": ("vorbis-tools", "oggenc/oggenc"), "oggdec": ("vorbis-tools", "oggdec/oggdec")}
for command, (release, executable) in AUDIO_PROGRAMS.items():
    version, group, digest = AUDIO_RELEASES[release]
    directory = f"{release}-{version}"
    PACKAGES[command] = (version, [command], f"https://downloads.xiph.org/releases/{group}/{directory}.tar.gz", digest, directory, "tar.gz")
PACKAGES["audio_suite"] = ("1.1.0", ["sox", "soxi"], None, None, None, "tar.gz")
for metadata_file in sorted((ROOT / "desk/program").glob("*/program.json")):
    metadata = json.loads(metadata_file.read_text())
    if "build" in metadata:
        PACKAGES[metadata["name"]] = (metadata["version"], metadata["commands"], None, None, None, metadata["extension"])


def fetch_source(url, digest, source_dir, extension="tar.gz"):
    archive = WORK / url.rsplit("/", 1)[-1]
    if not archive.exists():
        with urllib.request.urlopen(url, timeout=90) as response:
            archive.write_bytes(response.read())
    if hashlib.sha256(archive.read_bytes()).hexdigest() != digest:
        raise RuntimeError(f"Source checksum mismatch: {archive}")
    if not (WORK / source_dir).exists():
        if extension == "zip":
            with zipfile.ZipFile(archive) as bundle:
                for item in bundle.namelist():
                    if not (WORK / item).resolve().is_relative_to(WORK.resolve()):
                        raise RuntimeError("Unsafe archive path")
                bundle.extractall(WORK)
        elif extension == "7z":
            # Verify paths before handing this pinned source archive to 7-Zip.
            listing = subprocess.check_output(["7z", "l", "-slt", str(archive)], text=True).split("----------", 1)[1]
            for line in listing.splitlines():
                if line.startswith("Path = "):
                    path = line[7:]
                    if "\\" in path or ":" in path or not (WORK / source_dir / path).resolve().is_relative_to((WORK / source_dir).resolve()):
                        raise RuntimeError("Unsafe archive path")
            subprocess.run(["7z", "x", "-y", f"-o{WORK / source_dir}", str(archive)], check=True)
        else:
            with tarfile.open(archive) as bundle:
                bundle.extractall(WORK, filter="data")
    return WORK / source_dir, archive


def publish(name, license_text, source_archive=None, dependencies=()):
    version, commands, url, digest, source_dir, extension = PACKAGES[name]
    custom, output = ROOT / "desk/program" / name, ROOT / "build" / name
    license_text = "\n".join(line.expandtabs(4).rstrip() for line in license_text.splitlines()) + "\n"
    (custom / "LICENSE").write_text(license_text)
    (output / f"{name}-LICENSE").write_text(license_text)
    (output / f"{name}.d.ts").write_text("declare function createProgram(options?: any): Promise<any>;\nexport default createProgram;\n")
    previous = json.loads((custom / "program.json").read_text()) if (custom / "program.json").exists() else {}
    manifest = {"name": name, "version": previous["version"] if "build" in previous else version + "-jazu.1", "extension": extension,
                "commands": commands, "files": {"wasm": f"build/{name}/{name}.wasm", "loader": f"build/{name}/{name}.js"},
                "sha256": hashlib.sha256((output / f"{name}.wasm").read_bytes()).hexdigest(), "flags": {"applet": False}}
    for key in ["build", "replaces"]:
        if key in previous:
            manifest[key] = previous[key]
    if url:
        manifest.update(source_url=url, source_sha256=digest)
    (custom / "program.json").write_text(json.dumps(manifest, indent=4) + "\n")
    with tarfile.open(output / f"{name}-port.tar.gz", "w:gz") as bundle:
        for path in sorted(custom.glob("*")):
            if path.is_file():
                bundle.add(path, arcname=f"{name}/{path.name}")
        for relative in [*manifest.get("build", {}).get("sources", []), *manifest.get("build", {}).get("headers", [])]:
            path = (custom / relative).resolve()
            if not path.is_relative_to((ROOT / "desk/program").resolve()):
                raise RuntimeError("Program source escapes its owning tree")
            if path.parent != custom.resolve():
                bundle.add(path, arcname=str(path.relative_to((ROOT / "desk/program").resolve())))
        bundle.add(Path(__file__), arcname="common/build_extra.py")
        for archive in dependencies:
            bundle.add(archive, arcname=f"dependencies/{archive.name}")
        if name == "image_tools":
            for file in ["stb_image.h", "stb_image_write.h"]:
                bundle.add(ROOT / "desk/program/image_suite" / file, arcname=f"image_suite/{file}")
        if manifest.get("build", {}).get("generate") == "mime":
            bundle.add(output / "mime_table.h", arcname=f"{name}/mime_table.h")
            for file in ["shared/mime.ts", "src/action/build/program_mime.ts"]:
                bundle.add(ROOT / file, arcname=file)
    shutil.copyfile(source_archive or output / f"{name}-port.tar.gz", output / f"{name}-source.{extension}")
    print(f"Built {name}: {', '.join(commands)}", flush=True)


_audio_built = set()


def build_audio(name):
    release, executable = AUDIO_PROGRAMS[name]
    dependencies = ["libogg", "opus", "libopusenc", "opusfile"] if release == "opus-tools" else ["libogg", "libvorbis"]
    sources, archives = {}, {}
    for key in [*dependencies, release]:
        version, group, digest = AUDIO_RELEASES[key]
        directory = f"{key}-{version}"
        sources[key], archives[key] = fetch_source(f"https://downloads.xiph.org/releases/{group}/{directory}.tar.gz", digest, directory)
    prefix = WORK / "audio-prefix"
    env = {**os.environ, "CFLAGS": "-Os", "EM_PKG_CONFIG_PATH": str(prefix / "lib/pkgconfig")}
    options = {
        "libogg": [],
        "libvorbis": ["--disable-docs", "--disable-examples"],
        "opus": ["--disable-extra-programs", "--disable-doc", "--disable-intrinsics", "--disable-rtcd"],
        "libopusenc": ["--disable-examples", "--disable-doc"],
        "opusfile": ["--disable-http", "--disable-examples", "--disable-doc"],
        "opus-tools": ["--without-flac"],
        "vorbis-tools": ["--disable-ogg123", "--disable-ogginfo", "--disable-vorbiscomment", "--disable-vcut", "--without-flac", "--without-speex"],
    }
    for key in [*dependencies, release]:
        if key in _audio_built:
            continue
        # Older releases predate the wasm32 triplet. Reuse the pinned libogg
        # GNU config scripts; codec/CLI C sources remain unmodified.
        for script in ["config.sub", "config.guess"]:
            modern = sources["libogg"] / script
            for target in sources[key].rglob(script):
                if target != modern:
                    shutil.copyfile(modern, target)
        is_cli = key == release
        settings = {**env, "LDFLAGS": shlex.join(FLAGS) if is_cli else ""}
        subprocess.run(["emconfigure", "./configure", "--config-cache", "--host=wasm32-unknown-emscripten", f"--prefix={prefix}", "--disable-shared", "--enable-static", *options[key]], cwd=sources[key], env=settings, check=True)
        targets = ["opusenc", "opusdec"] if key == "opus-tools" else []
        subprocess.run(["emmake", "make", "-j2", *targets], cwd=sources[key], env=settings, check=True)
        if not is_cli:
            subprocess.run(["emmake", "make", "install"], cwd=sources[key], env=settings, check=True)
        _audio_built.add(key)
    output, custom = ROOT / "build" / name, ROOT / "desk/program" / name
    output.mkdir(parents=True, exist_ok=True)
    custom.mkdir(parents=True, exist_ok=True)
    binary = sources[release] / executable
    shutil.copyfile(binary, output / f"{name}.js")
    shutil.copyfile(binary.with_suffix(".wasm"), output / f"{name}.wasm")
    notices = "\n\n".join(f"{key} {AUDIO_RELEASES[key][0]}\n" + (sources[key] / "COPYING").read_text() for key in [release, *dependencies])
    publish(name, notices, archives[release], [archives[key] for key in dependencies])


def run(args):
    subprocess.run([str(arg) for arg in args], check=True, cwd=ROOT)


def adapter_names():
    return [path.parent.name for path in sorted((ROOT / "desk/program").glob("*/program.json")) if json.loads(path.read_text()).get("runtime")]


def build_adapter(name):
    """Package adapter source; genuine runtime assets remain separate inputs."""
    custom, output = ROOT / "desk/program" / name, ROOT / "build" / name
    metadata = json.loads((custom / "program.json").read_text())
    if metadata["runtime"] != f"desk/program/{name}/runtime.ts" or "sha256" in metadata or "files" in metadata:
        raise RuntimeError("Adapters must declare their runtime without a nominal WASM")
    output.mkdir(parents=True, exist_ok=True)
    license_text = "JAZU TypeScript adapter source:\n\n" + (ROOT / "LICENSE").read_text()
    if name == "python_suite":
        license_text += "\n\nBackend: Pyodide 0.27.8 (MPL-2.0), including CPython (PSF License).\nRuntime source and license notices: https://github.com/pyodide/pyodide/tree/0.27.8\nCPython source/license: https://github.com/python/cpython\nThe adapter source archive does not contain a replacement Python interpreter.\n"
    elif name == "gcc":
        license_text += "\n\nBackend: the separately distributed clang/clang WebC package; LLVM/Clang use Apache-2.0 WITH LLVM-exception.\nSource/license: https://github.com/llvm/llvm-project\nWasmer SDK (transport/execution):\n\n" + (ROOT / "node_modules/@wasmer/sdk/LICENSE").read_text()
    license_text = "\n".join(line.expandtabs(4).rstrip() for line in license_text.splitlines()) + "\n"
    (custom / "LICENSE").write_text(license_text)
    (output / f"{name}-LICENSE").write_text(license_text)
    archive = output / f"{name}-source.{metadata['extension']}"
    with tarfile.open(archive, "w:gz") as bundle:
        for path in sorted(custom.glob("*")):
            if path.is_file():
                bundle.add(path, arcname=f"{name}/{path.name}")
        bundle.add(Path(__file__), arcname="common/build_extra.py")
    shutil.copyfile(archive, output / f"{name}-port.tar.gz")
    for suffix in [".wasm", ".js", ".d.ts"]:
        (output / f"{name}{suffix}").unlink(missing_ok=True)
    print(f"Packaged adapter {name}; no nominal WASM/loader", flush=True)


def build_document_archive(name, source, archive):
    output, custom = ROOT / "build" / name, ROOT / "desk/program" / name
    dependencies = []
    if name == "sevenzip":
        # Upstream's POSIX physical-memory query is unavailable in a browser.
        # Size the allocator from the actual configured WASM heap ceiling.
        path = source / "CPP/Windows/System.cpp"
        path.chmod(path.stat().st_mode | 0o200)
        text = path.read_text()
        if "#include <emscripten/heap.h>" not in text:
            before = "bool GetRamSize(size_t &size)\n{\n  UInt64 size64;"
            if before not in text:
                raise RuntimeError("7-Zip platform adaptation no longer matches upstream")
            text = text.replace('#include "System.h"', '#include "System.h"\n#ifdef __EMSCRIPTEN__\n#include <emscripten/heap.h>\n#endif')
            text = text.replace(before, "bool GetRamSize(size_t &size)\n{\n#ifdef __EMSCRIPTEN__\n  size = emscripten_get_heap_max();\n  return true;\n#endif\n  UInt64 size64;")
            text = text.replace("  struct sysinfo info;", "#ifndef __EMSCRIPTEN__\n  struct sysinfo info;").replace("  size64 = (UInt64)info.mem_unit * info.totalram;", "  size64 = (UInt64)info.mem_unit * info.totalram;\n#endif")
            path.write_text(text)
        directory = WORK / "7zip-build"
        subprocess.run([
            "make", "-B", "-f", "makefile.gcc", "-j4", f"O={directory}", "PROG=sevenzip.js",
            "CC=emcc", "CXX=em++", "ST_MODE=1", "USE_ASM=",
            # This GCC-only pragma is unknown to the pinned Clang; retain its
            # warning while preserving upstream's errors for all other warnings.
            "CFLAGS_WARN_WALL=-Werror -Wall -Wextra -Wno-error=unknown-warning-option",
            "CXXFLAGS_EXTRA=-fexceptions", "LFLAGS_STRIP=", "LFLAGS_NOEXECSTACK=",
            f"LDFLAGS={shlex.join(FLAGS)} -fexceptions", "MY_LIBS=", "LIB2=",
        ], cwd=source / "CPP/7zip/Bundles/Alone", check=True)
        binary = directory / "sevenzip.js"
        license_text = "\n\n".join((source / "DOC" / file).read_text() for file in ["License.txt", "copying.txt", "lzma.txt"])
    else:
        run(["emcc", "-sUSE_ZLIB=1", "-sUSE_LIBJPEG=1", "-c", "-x", "c", "/dev/null", "-o", WORK / "qpdf-dependencies.o"])
        sdk = Path(shutil.which("emcc")).resolve().parent
        sysroot = sdk / "cache/sysroot"
        directory = WORK / "qpdf-build"
        configure = ["emcmake", "cmake", "-S", str(source), "-B", str(directory), "-DCMAKE_BUILD_TYPE=MinSizeRel", "-DBUILD_DOC=OFF", "-DBUILD_SHARED_LIBS=OFF", "-DBUILD_STATIC_LIBS=ON", "-DINSTALL_EXAMPLES=OFF", "-DUSE_IMPLICIT_CRYPTO=OFF", "-DREQUIRE_CRYPTO_NATIVE=ON", f"-DZLIB_H_PATH={sysroot / 'include'}", f"-DZLIB_LIB_PATH={sysroot / 'lib/wasm32-emscripten/libz.a'}", f"-DLIBJPEG_H_PATH={sysroot / 'include'}", f"-DLIBJPEG_LIB_PATH={sysroot / 'lib/wasm32-emscripten/libjpeg.a'}", "-DCMAKE_C_FLAGS=-sUSE_ZLIB=1 -sUSE_LIBJPEG=1", "-DCMAKE_CXX_FLAGS=-sUSE_ZLIB=1 -sUSE_LIBJPEG=1 -fexceptions"]
        env = {**os.environ, "PKG_CONFIG_LIBDIR": str(WORK / "no-host-pkgconfig")}
        # CMake's type-size checks link a stand-alone WASM. Run them before
        # enabling the worker loader flags, then configure the CLI's final link.
        subprocess.run([*configure, "-U*SIZEOF_SIZE_T*", "-DCMAKE_EXE_LINKER_FLAGS="], env=env, check=True)
        subprocess.run([*configure, f"-DCMAKE_EXE_LINKER_FLAGS={shlex.join(FLAGS)} -sUSE_ZLIB=1 -sUSE_LIBJPEG=1"], env=env, check=True)
        run(["cmake", "--build", directory, "--target", "qpdf", "--parallel", "4"])
        binary = directory / "qpdf/qpdf.js"
        dependencies = [sdk / "cache/ports/zlib/v1.3.1.tar.gz", sdk / "cache/ports/libjpeg.v9f.tar.gz"]
        license_text = (source / "LICENSE.txt").read_text()
        for dependency, suffix in zip(dependencies, ["README", "README"]):
            with tarfile.open(dependency) as bundle:
                member = next(member for member in bundle if member.name.endswith("/" + suffix))
                license_text += "\n\n" + bundle.extractfile(member).read().decode()
    shutil.copyfile(binary, output / f"{name}.js")
    shutil.copyfile(binary.with_suffix(".wasm"), output / f"{name}.wasm")
    publish(name, license_text, archive, dependencies)


def build(name):
    if name in adapter_names():
        return build_adapter(name)
    if name in AUDIO_PROGRAMS:
        return build_audio(name)
    version, commands, url, digest, source_dir, extension = PACKAGES[name]
    output = ROOT / "build" / name
    custom = ROOT / "desk" / "program" / name
    output.mkdir(parents=True, exist_ok=True)
    custom.mkdir(parents=True, exist_ok=True)
    source = None
    archive = None
    if url:
        source, archive = fetch_source(url, digest, source_dir, extension)
    if name in ["qpdf", "sevenzip"]:
        return build_document_archive(name, source, archive)

    extra = []
    if name == "scheme":
        (output / "desk_scheme_init.h").write_text("static const char desk_scheme_init[] = " + json.dumps((source / "init.scm").read_text()) + ";\n")
        sources = [custom / "cli.c", source / "scheme.c"]
        extra = [f"-I{source}", f"-I{output}", "-DSTANDALONE=0", "-DUSE_DL=0", "-DUSE_STRLWR=0", "-Wno-switch"]
        license_text = (source / "COPYING").read_text()
    elif name == "lua":
        sources = sorted(p for p in (source / "src").glob("*.c") if p.name != "luac.c")
        extra = ["-DLUA_USE_POSIX"]
        license_text = (source / "doc" / "readme.html").read_text()
    elif name == "quickjs":
        sources = [custom / "cli.c"] + [source / file for file in ["quickjs.c", "dtoa.c", "libregexp.c", "libunicode.c", "cutils.c"]]
        extra = [f"-I{source}", "-D_GNU_SOURCE", f'-DCONFIG_VERSION="{version}"']
        license_text = (source / "LICENSE").read_text()
    elif name == "sqlite3":
        sources = [source / "shell.c", source / "sqlite3.c"]
        extra = ["-DSQLITE_THREADSAFE=0", "-DSQLITE_OMIT_LOAD_EXTENSION", "-DSQLITE_OMIT_WAL", "-DSQLITE_ENABLE_FTS5", "-DSQLITE_ENABLE_RTREE", "-DSQLITE_DISABLE_LFS"]
        license_text = "SQLite is in the public domain. https://sqlite.org/copyright.html\n" + (source / "sqlite3.c").read_text()[:1500]
    else:
        sources = [custom / f"{name}.c"]
        metadata = json.loads((custom / "program.json").read_text())
        if "build" in metadata:
            sources = [(custom / path).resolve() for path in metadata["build"]["sources"]]
            if any(not path.is_relative_to((ROOT / "desk/program").resolve()) or path.suffix != ".c" for path in sources):
                raise RuntimeError("Invalid local program sources")
            extra = metadata["build"].get("flags", [])
            if metadata["build"].get("generate") == "mime":
                run([os.environ.get("EMSDK_NODE", "node"), ROOT / "src/action/build/program_mime.ts", output / "mime_table.h"])
                extra = [*extra, f"-I{output}"]
        if name == "pdf_suite":
            extra = ["-sUSE_ZLIB=1"]
        license_text = (ROOT / "desk/program/image_suite/LICENSE").read_text() if name == "image_tools" else (custom / "LICENSE").read_text()

    run(["emcc", *sources, *FLAGS, *extra, "-lm", "-o", output / f"{name}.js"])
    publish(name, license_text, archive)


if __name__ == "__main__":
    if " 4.0.20 " not in subprocess.check_output(["emcc", "--version"], text=True):
        raise RuntimeError("Activate Emscripten 4.0.20 before building")
    WORK.mkdir(parents=True, exist_ok=True)
    available = [*PACKAGES, *adapter_names()]
    for name in sys.argv[1:] or available:
        if name not in available:
            raise RuntimeError(f"Unknown package: {name}")
        build(name)
