# Browser-local development environment roadmap

Planning document for future agents. This is not authorization to rewrite the repository, replace every upstream package, or change accepted component definitions. `COMPONENTS.md` remains authoritative; record approved implementation decisions there using its document rules before implementing them.

## Objective

Provide a portable, setup-free, Linux-like development workspace in a permitted browser. A user selects a directory on Windows or another host and edits, builds and runs supported projects locally without installing WSL, a native agent or a cloud execution environment.

- Project contents stay on the client by default. Remote execution is not the solution for this mode.
- Prefer genuine upstream programs compiled to WASM and established browser runtimes over instruction-set emulation or command-name imitations.
- Programs share a coherent filesystem, process model, streams and permissions.
- Compatibility is explicit. This is not a promise to run arbitrary Linux binaries, Docker images, native extensions or every upstream package.
- Browser permissions, managed-device policy, memory and storage limits still apply. Do not attempt to bypass them.
- Google Drive and other remote mounts are explicitly opt-in networked resources. They cannot be described as strictly client-only storage.

## Current foundation

- Desk already has a browser process table, Workers, pipes, cancellation, an Emscripten filesystem adapter, OPFS/device-folder mounts and a virtual filesystem.
- Genuine upstream ports include BusyBox/ash, QuickJS, Lua, TinyScheme, SQLite and several build/conversion tools. Upstream provenance does not imply full browser compatibility.
- Python execution uses Pyodide and now shares workspace files, but its `pip`/`venv` command adapters still contain simulated behavior.
- The GCC-named adapter uses a Clang/Wasmer compilation service with a separate workspace. It is not upstream GCC.
- Familiar names also cover custom Rust, Java, Perl, binary-execution, archive and document subsets. Successful version output or a trivial example does not establish compatibility.
- CMS project mounts, Host Computer and remote node resources are separate backends. A mounted repository is not automatically an execution environment on its storage machine.

## Priorities

### P0: truthful behavior and inventory

- [ ] Inventory every manifest and actual dispatch path, including TypeScript runtime overrides and non-WASM builtins.
- [ ] Record upstream/custom provenance, actual runtime version, supported commands/options, dependencies, license, reproducible recipe and tested limitations.
- [ ] Label packages as upstream port, runtime adapter, custom subset or simulation; show the distinction in the tool catalog and help.
- [ ] Remove simulated successful installation/checking. Unsupported operations must fail with a useful nonzero result.
- [ ] Replace `pip install`'s printed success with real supported installation or an explicit unsupported result; replace hard-coded installed-package lists.
- [ ] Stop representing the Rust evaluator and generated shell wrappers as a real Rust compiler/Cargo build/check.
- [ ] Independently verify generated archives, audio and documents. Matching a magic header or reading output with the same custom parser is insufficient.

### P1: one browser-kernel contract

- [ ] Specify a versioned, language-independent host interface before rewriting or porting additional tools.
- [ ] Define filesystem handles, path normalization, mount identity, working directories, metadata, permissions, rename semantics, append/truncate, errors and cancellation.
- [ ] Define binary stdin/stdout/stderr, pipes, EOF, backpressure, exit status, environment, subprocess creation and signal limitations.
- [ ] Declare optional capabilities such as networking, watching, links and locking. Return explicit unsupported errors rather than false success.
- [ ] Keep browser resource handles behind the host boundary; packages receive scoped capabilities rather than DOM objects or unrestricted host access.
- [ ] Evaluate WASI/WIT interfaces where useful, while keeping adapters for existing Emscripten and Pyodide programs. Browser shims still need implementation and verification.
- [ ] Create shared contract tests so C, Rust, Python and JavaScript adapters observe the same files and process semantics.

### P2: filesystem correctness and performance

- [ ] Treat the selected-directory mount as authoritative for project source and intended outputs.
- [ ] Keep toolchains, reproducible dependency caches and temporary build files in browser-local storage when appropriate; explain retention and export behavior.
- [ ] Specify write-through versus explicit commit behavior, conflict detection, crash recovery, flush guarantees and external-edit handling.
- [ ] Avoid silent independent copies of the workspace in each runtime. If a runtime requires a snapshot, make synchronization explicit and tested.
- [ ] Batch metadata/directory operations, cache with invalidation, transfer binary buffers and chunk large I/O. Avoid JSON number arrays for bulk data.
- [ ] Profile Worker-to-host crossings and mount latency before replacing languages or enlarging buffers.
- [ ] Fix compiler whole-file unchunked transfers, flattened source paths and shallow include-directory copying.
- [ ] Account for providers with different capabilities: OPFS, selected host folders, memory and remote mounts do not have identical semantics.
- [ ] Decide how terminal Git works: the current CMS file transport blocks direct `.git` writes and Versions uses native server Git. A browser Git port alone does not resolve this boundary.

### P3: client-only privacy

- [ ] Separate tool/package downloading from execution of project code. Dependency metadata and private package names also need a stated privacy policy.
- [ ] In strict local mode, disable automatic Editor/Repo publication, remote execution, remote mounts, source uploads and project-data telemetry.
- [ ] Enforce network permissions at every execution boundary, including JavaScript access from Python, subprocesses, previews and service workers; do not rely solely on a cooperative kernel API.
- [ ] Provide an explicit offline/local-only mode and explicit opt-in exceptions for networked development.
- [ ] Test network requests with distinctive synthetic project contents, unauthorized destinations, permissions revocation and sign-out. Document what these tests do and do not prove.

### P4: complete development workflows

- [ ] Python: genuine supported package installation, nested imports, binary I/O, tests and documented package/environment persistence. Explain unsupported native wheels.
- [ ] JavaScript/TypeScript: evaluate an established browser Node runtime against representative repositories. QuickJS is not Node compatibility.
- [ ] Evaluate filesystem integration, browser requirements, native-addon limitations, service-worker interactions, licensing and privacy before choosing WebContainers or another runtime.
- [ ] C/C++: use a genuine compiler, preserve source/header paths, provide a compatible sysroot and verify multi-file builds and executable loading.
- [ ] Add other language ecosystems only after proving their genuine compiler/runtime and dependency workflows; do not replace them with evaluators bearing upstream names.
- [ ] Define browser-local development-server previews and virtual port routing. Do not imply that an ordinary browser can open arbitrary host TCP listeners.
- [ ] Publish a tested compatibility matrix for project types and dependency classes, including unsupported cases.

### P5: reproducibility and performance gates

- [ ] Pin and verify toolchain/package artifacts, retain licensing/provenance, and test restore/rebuild from a clean checkout.
- [ ] Lazy-load tools and cache immutable artifacts locally; avoid downloading every language runtime for a simple shell session.
- [ ] Measure cold download/boot separately from warm command startup, execution, metadata operations and writing back to the selected directory.
- [ ] Benchmark many small files, large binary files, nested includes, dependency installation and repeated incremental builds on representative constrained computers.
- [ ] Set numerical budgets after collecting baselines; report hardware, browser, storage provider, cache state, memory and project size.
- [ ] Keep upstream regression tests and independent format readers; add project-level compatibility tests rather than only miniature demonstrations.

## Rust decision: evaluate selective use, not a wholesale rewrite

The browser host contract, resource ownership and data movement determine interoperability. Rewriting all packages into Rust does not create filesystem access, process support, Node compatibility or browser permissions automatically.

- [ ] First port mature upstream computation through the shared host contract, preserving its algorithms and regression tests.
- [ ] Consider Rust for bounded new kernel services or profiled CPU/memory hotspots where its ownership model and tooling provide a measurable benefit.
- [ ] Keep DOM, permission prompts and browser API integration in a browser-facing adapter where appropriate. Rust/WASM can call this adapter; it does not replace the browser host.
- [ ] Before replacing an existing module, benchmark the current implementation, an optimized adapter and a Rust prototype on the same workload.
- [ ] Include binary/download size, startup, memory, boundary crossings, compatibility, upstream updates and maintenance cost in the decision.
- [ ] An agent task should specify one component, host interfaces, supported behavior and differential tests. Do not ask an agent to recreate an entire mature compiler/runtime solely from its codebase.
- [ ] Preserve upstream licensing and notices when porting or translating code; a language translation does not remove those obligations.
- [ ] Keep unsupported behavior explicit. An optimized rewrite that silently accepts unsupported input repeats the current imitation problem.

## Acceptance projects

1. JavaScript/TypeScript: select a local directory, install supported dependencies, run tests, make an incremental edit and start a browser-local preview.
2. Python: install a supported package, import nested modules, run tests and persist results in the same selected directory visible in Files.
3. C/C++: compile multiple source files with duplicate basenames in different directories and nested headers, run the supported output and verify incremental rebuilding.
4. Cross-runtime I/O: pipe bytes between upstream tools and language runtimes; verify binary fidelity, shared working directories, cancellation, EOF and conflicting writes.
5. Client-only mode: verify these workflows without uploading project contents or silently switching to a remote execution backend.

Finish these before expanding the command catalog. Separate implementation status from owner acceptance; do not mark planned work complete based on this document.

## Starting points and references

- Runtime/process ABI: `desk/kernel/{process,wasm_host,wasm_protocol,worker_runtime}.ts`.
- Filesystems: `desk/fs/{vfs,opfs,overlay}.ts`, `desk/server/fs.ts`.
- Package dispatch: `desk/window/shell.ts`, `desk/program/*/program.json`.
- Existing adapters: `desk/program/python_suite/{runtime,filesystem}.ts`, `desk/program/gcc/{runtime,service}.ts`.
- Project selection: `desk/menu/projects.ts`; policy and Git: `src/server/editor/projects.ts`.
- [Current Desk commands and limitations](docs/src/desk-commands.md), [Desk architecture](docs/src/desk.md), [CMS handoff](docs/feat/cms-handoff.md).
- [Rust browser target limitations](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html).
- [Component Model and cross-language interfaces](https://component-model.bytecodealliance.org/design/why-component-model.html).
- [WebContainers](https://webcontainers.io/guides/introduction), [filesystem](https://webcontainers.io/guides/working-with-the-file-system), [native-addon limitations](https://developer.stackblitz.com/platform/webcontainers/troubleshooting-webcontainers), [commercial use](https://webcontainers.io/enterprise).
- [Pyodide package installation](https://micropip.pyodide.org/en/latest/project/api.html).
