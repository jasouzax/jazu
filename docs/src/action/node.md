# Node management

Inventory and service controls use the configured `servers` catalog:

```powershell
node src/main.ts node list
node src/main.ts node list --role browser
node src/main.ts node list --inspect --json
node src/main.ts node status windows-pc
node src/main.ts node logs windows-pc --lines 100
node src/main.ts node stop windows-pc
node src/main.ts node start windows-pc
node src/main.ts node restart windows-pc
```

`list` shows every configured node, its service states, installation method and available local/SSH control. `--role NAME` filters by configured service. The normal list checks signed health with a three-second deadline and queries local service controllers. `--inspect` also queries remote controllers over verified SSH; those requests have a ten-second deadline. Inventory checks at most four nodes concurrently and retains entries whose checks fail. `status NAME` includes the origin, controller, installed version, running commit and diagnostic reason. `--json` emits an array for `list` and an object for `status` or a control command.

| State | Meaning |
|---|---|
| `ready` | The signed origin confirms this node's identity, readiness and configured services. |
| `starting` | The origin responds with readiness false. |
| `degraded` | The origin is ready but reports different services from the catalog. |
| `running` | The controller confirms an active process; HTTP readiness is unverified. |
| `stopped` | The controller confirms the process is stopped. |
| `unreachable` | The health request failed or timed out, and process state is unknown. |
| `unverified` | Signing credentials, access or a valid identity response are unavailable. |
| `unconfigured` | No managed installation is configured. |

Service entries distinguish configured roles from roles reported by the node. Unverified services remain `unknown`; a failed HTTP request alone never means the process is stopped. Controller failures also retain an unknown process state. The signed origin reports aggregate readiness rather than independent per-service diagnostics.

`start`, `stop` and `restart` operate the existing Windows interactive task, Linux init service or container. Starting an already active process is idempotent. These commands preserve role assignments, source, private configuration and startup settings. Stopping a node interrupts all its services; use `node disable ROLE` for a persistent role removal, or full `node disable` to remove its registration and disable startup. Service controls do not run an update or cloud deployment.

`logs NAME --lines N` reads the node's Windows log, systemd journal or container output, including container stderr. The default is 80 lines; the allowed range is 1–1000, with at most 1 MiB retained. OpenRC/runit installations need their host's logger because no log destination is configured here. Known credentials from the controller and the node's own private environment are redacted. `--json` returns `{id, log}`. Remote log reads execute on the managed host; private environment files are never transferred.

Named forms also work as `node go NAME restart`, `--node-status NAME`, `--node-list` and `--node-logs NAME --lines 100`. Without a name, controls use the selected node, `JAZU_NODE_ID`, a locally registered site or the hostname. Windows management runs from that node's registered site checkout; Linux management uses local service authority or the saved SSH connection. Remote Windows management over SSH is not provided.

## Website Computes access

List local ownership and rights, or edit individual grants without replacing other users:

```powershell
node src/main.ts node users windows-pc
node src/main.ts node users windows-pc --json
node src/main.ts node users windows-pc --add-owner GOOGLE_SUBJECT
node src/main.ts node users windows-pc --add-owner eva@jasouza.com
node src/main.ts node users windows-pc --set-member john@ppl.jasouza.com:rw --member-root "D:/shared"
node src/main.ts node users windows-pc --remove-member john@ppl.jasouza.com
node src/main.ts node users windows-pc --remove-owner GOOGLE_SUBJECT
node src/main.ts node users windows-pc --project calculator
```

`node users` (`-nq`, `--node-users`) reports owners, members, `rwx` grants, passkeys and guest access. It labels the local configuration: website membership overrides may differ; the deployed list is under **Account → Resource access**. `--project ID` selects only that existing project share. `--add-owner` and `--remove-owner` accept comma-separated principals. `--set-member` adds or replaces only the named member's rights; `--remove-member` accepts comma-separated accounts. Owners always have all rights: remove ownership before reducing an account to a partial member. Read-only commands never save or deploy anything.

For a legacy policy, `--add-owner` establishes explicit ownership and preserves old `users` as full-rights members. It replaces implicit website-owner access: name that immutable Google subject explicitly to retain its access. Other incremental edits require explicit ownership first. Removing the last owner is allowed; local administration remains recovery. Edits atomically preserve unrelated configuration and stamp a local policy revision. Run `cloud force` explicitly afterward: it replaces live membership overrides with the saved local policy. Individual edit flags also work with `node access` and `node new`.

Each node has an optional `access` policy. Its default grants the configured site owner control after two distinct passkeys are registered and a passkey is verified in the current browser session. Explicit `owners` and `members` replace that implicit grant with per-resource ownership and independent read, write and execute rights. See [JAZU accounts and project sharing](../resource-access.md) for enrollment, ownership transfer, approved actions and recovery. Website administration and custom API authorization retain their independent rules; shared-project research editing follows project membership.

```powershell
node src/main.ts node access windows-pc
node src/main.ts node access windows-pc --passkeys 1
node src/main.ts node access windows-pc --passkeys 0
node src/main.ts node access windows-pc --owner false --users GOOGLE_SUBJECT --passkeys 1
node src/main.ts node access windows-pc --guest true --guest-root "D:/project/shared"
node src/main.ts node access windows-pc --guest false
```

These commands inspect or change the local `config.json`; `--json` returns the node ID, normalized policy and whether this command changed it. They never deploy or restart services. The same policy options can accompany `node new NAME` when registering a node. Use `--users SUBJECT1,SUBJECT2` to replace the allowed-user list or `--users none` to clear it. Subjects are immutable Google account IDs, not email addresses. `--owner false` removes the implicit owner grant; an explicitly listed subject can still qualify independently.

| Setting | Effect |
|---|---|
| `passkeys: 0` | Allowed signed-in users need no passkey proof. Account login is still required. |
| `passkeys: 1` | At least one registered credential and verified session proof. |
| `passkeys: 2` | At least two registered credentials and verified session proof; the default. |
| `guest: true` | Anyone may browse and download files from the explicit `guest_root`. No terminal, writes, browser sessions or private API discovery. |

One synced credential on two devices counts as one passkey. The policy counts registered credentials; it does not require sequential verification of every credential. Guest file access is an independent read-only grant, including for signed-in users who do not meet the control requirement. Native host login retains its OS account verification.

`guest_root` must name an existing absolute native directory on the node, inside its exposed filesystem root. It is required when enabling guest access; guest paths appear relative to that directory, and symlinks cannot escape it. On Windows a value such as `D:/project/shared` works. On Linux use a path such as `/srv/jazu/shared`. Guest access requires an updated node agent; agents without scoped-file support remain unavailable to guests.

For example, the authored node descriptor may include:

```json
"access": {
  "owner": true,
  "users": ["117000000000000000000"],
  "passkeys": 1,
  "guest": false
}
```

Apply changes to the website with an explicit cloud deployment, and restart updated node software to advertise guest-file support:

```powershell
node src/main.ts cloud force
node src/main.ts node restart windows-pc
```

The deployed Worker receives the policies in `NODE_ACCESS`. The website only discovers permitted live nodes, and marks guest Computes read-only. Every socket command and agent response is checked against the current deployed policy; session proof is refreshed at most every five seconds during activity, with immediate socket revocation on sign-out, account deletion and passkey removal. Existing connections close when their policy changes, including a change of shared directory. A selected-node enrollment preserves other nodes' deployed grants; pending local edits for those nodes wait for a full cloud deployment. Permission checks stay on the backend even if the browser sends forged commands or scope fields. Invalid policies fail closed.

## Updates and role assignments

`node go NAME` reports a configured node's branch, checkout commit, version, roles, service state and free space. `node update NAME` updates it over SSH. `node update` updates this host using `JAZU_NODE_ID` (or its hostname). The equivalent selection forms are `node go NAME update` and `-ng NAME -nu`.

SIGINT and SIGTERM request shutdown from the owning node, including while its API listener is starting. Shutdown clears management readiness, closes its browser, channels and LAN server, and releases both signal handlers. The repository/pipeline listener closes its own resources without exiting the process that owns it, so other node services can finish their cleanup.

Pipeline shutdown cancels active worker process trees and waits for their run records to settle. The same cancellation reaches Git staging and dependency preparation; those commands cannot outlive the listener while a replacement runtime is being prepared.

An AutoJS window's Custom APIs disclosure manages the saved script on the node where that window was opened. It fixes the source field to that path, lists only that source's versions, and provides deploy, refresh, rollback and stop using the existing owner/CSRF-protected supervisor. Save edits before deploying. API releases run in isolated child processes; starting or stopping the automation-browser session is independent. Sessions retains its general source picker for other scripts.

```powershell
node src/main.ts node go home
node src/main.ts node update home
node src/main.ts node update staging
```

The same arguments work with the compiled `jazu.exe` or `jazu`. Each controlling device needs this public `config.json` and its own private `SERVER_SSH_PERSONAL` / `SERVER_SSH_STAGING` entries. Hyphens in IDs become underscores in environment names. `SERVER_SSH` is the fallback when both installations share one Pi. Targets are `user[:password]@host[:port][=key]`; passwords may contain colons and @. Keys and SSH agents are supported. Host identity must match OpenSSH `known_hosts` or the public `deployment.ssh_fingerprint` SHA-256 pin; there is no trust-on-first-use write.

Public `servers[].deployment` describes an existing installation:

- `method`: `script`, `exe` or `container` (`script` for local Windows).
- `directory`: the absolute application source root (a bare source repository for `exe`). Windows registers an existing checkout; Linux installations cannot share or nest application directories.
- `branch`: the branch fetched from `origin`, merged only by fast-forward.
- Script: `service`, with optional `service_scope: "user"`; system services use noninteractive sudo.
- Container: `container`, optional local `image` repository and `ports` mappings. No bind-mount configuration is accepted.
- `env_files`: existing private files **on the node**, merged in memory in order (later files win). `env_file` is the single-file alternative. File contents never travel from the controlling device to the node.
- `origin`: the node's cloud origin. Production and staging use different origins and agent credentials.
- `health_url`: a loopback `/health` URL. Readiness uses signed requests and checks the node ID, exact commit, roles and readiness signal, rather than accepting any listening process.

Updates hold a per-checkout Git lock, reject tracked edits and divergent histories, and check free space before Git/service changes. Script updates require 1 GiB free; container builds require 4 GiB (allow additional space for image layers and program assets). Tool errors omit arguments and captured output to avoid exposing remote credentials. On failure the updater attempts every rollback step, including restoring source, public runtime configuration, dependencies and service state. An interrupted connection may leave an update running: inspect status before retrying; do not blindly remove an update lock.

## Production script

The repository's production node is `home`, installed at `/home/jason/jazu-master`, on `master`, as systemd service `jazu-node`. It uses the Pi user's real environment, terminal and filesystem (`SERVER_ROOT=/`). Its LAN site listens on port 8080. The default is static so public pages remain available without internet or workerd; it does not mirror Cloudflare messages, sessions or databases. Set `serve.static` to false to use the separate persistent local cloud where workerd is supported; it is still a separate database, and Google sign-in still needs internet.

The service must select `.server/node-site.json`, generated by the updater. This public sidecar lets role changes survive restarts without modifying tracked `config.json`. `node go home node api` (or `-ng home -na`) adds a role, updates/restarts the node, then persists the resulting roles in the controlling device's authored config. Unsupported `people`/`services` selections fail before updating.

The production engine runner refuses staging engine jobs before loading or executing their code. Other declared project pipelines keep their own policy. New Linux installations and disable operations use the managed provisioning workflow; legacy installations remain supported by the updater.

## Staging container

The staging checkout at `/home/jason/jazu-staging` is only a control/build checkout. The image is built from an allowlist excluding environment files, Git metadata, caches and host state. Committed source enters the container through a Git bundle; authored content/media from its own control checkout is copied through a filtered archive, never through a host mount. Runtime configuration is stored separately from tracked files.

The running node has its own checkout and pipeline inside a Docker site volume per application commit, plus persistent state and home volumes. The checkout's `node_modules` links to the dependencies installed in the same container image so authored engine imports resolve without a host dependency mount. It has no host directory or Docker-socket mounts, privileged mode or host networking. Runtime limits are 1 CPU, 2 GiB RAM and 512 processes. Replacing the image leaves the old container available until signed readiness succeeds; rollback restores its old application volume. Persistent node state is retained, not reverted as a database snapshot.

Staging runs `repo`, `pipeline`, `api` and `browser`, with Xvfb for its Electron browser. The container-only Xvfb wrapper disables Chromium's nested OS sandbox, which requires namespaces Docker does not grant, and disables browser core dumps. Docker remains the outer isolation boundary; the wrapper does not apply to the host desktop or production script service. Its engine runner accepts only `staging`; production work is refused. Port 8789 on host loopback maps to its listener; 8081 on loopback maps to its local website. The `staging-server.jasouza.com` Tunnel ingress points at `http://127.0.0.1:8789`; the staging Worker's `PERSONAL_ORIGIN` must use that hostname. Exclude this hostname from the wildcard Worker route so requests reach the tunnel directly. Production's `home-server.jasouza.com` stays at `http://127.0.0.1:8788`.

Only declared node/local-cloud credentials enter the container. Publishing credentials are passed only when the pipeline role is enabled; SSH entries never enter it. Use the staging cloud credential profile so experimental publishing does not use production's agent identity. The staging pipeline builds/publishes Pages/R2 inside the container. Worker/Terraform infrastructure updates remain separate.

Packaged publishers preload Node-mode metadata before Wrangler starts. This preserves Node's argument layout across Wrangler's launcher and prevents its Electron-aware parser from treating the CLI entry path as a command argument. Standalone Node publication uses Wrangler's ordinary launcher.

The preload also skips zero-length stderr buffers while preserving their completion callbacks. Electron's Linux pipe can report `EFAULT` when Node's synchronous Git checks forward an empty stderr buffer; nonempty diagnostics retain their ordinary handling.

A fresh container renders its LAN site before its browser role reports readiness. Updates allow approximately ten minutes for this cold startup on small hosts, retaining the previous container until the signed identity and readiness checks pass. Script service startup has an approximately two-minute readiness budget after its build completes. A cold Docker image build can take tens of minutes on an SD card; its command budget is one hour and the SSH operation budget is ninety minutes. Other individual commands retain their twenty-minute limit. Keep the controlling device connected until the operation returns.

Source-only updates verify the running image by immutable ID, dependency versions, Electron binary, native build inputs, Docker recipe and all packaged programs. With the recipe's standalone Node runtime, a disposable container applies only changed committed files, removes obsolete source paths and produces a small image layer. It has no application state mounts, network or private environment. Untracked source-side files are excluded, and concurrent tracked edits abort packaging. Unchanged assets stay in the parent image.

This path requires 2 GiB free. Legacy runtime conversion reserves at least 4 GiB, rising to the unpacked image size plus 1 GiB; changed native inputs require an 8 GiB full rebuild. Another 64 MiB is reserved before building. Git bootstrap materializes the checkout once, and each ready program directory links to the image alongside tracked build metadata; CI receives independent writable copies. If a failed container update leaves less than 256 MiB available, the previous container is retained or restored and Git rollback waits for free space instead of truncating the public checkout. A successful retry reports the container replacement even when its source tip was already fetched. Build diagnostics stay bounded; storage exhaustion is reported without private tool output. Reclaim reproducible builder caches when needed, preserving application volumes and profiles.

The host kernel must support Docker memory limits; the updater refuses to build or replace a container when `docker info --format '{{.MemoryLimit}}'` is false. On Raspberry Pi OS, append `cgroup_memory=1 cgroup_enable=memory` to the single line in `/boot/firmware/cmdline.txt`, preserving its existing parameters, then reboot in a maintenance window. Confirm `memory` appears in `/sys/fs/cgroup/cgroup.controllers`. The optional [staging boot service](../../src/server/jazu-staging.service.example) applies the configured resource limits and starts the existing container only when that controller is available. It also reapplies limits that Docker discarded before the kernel feature was enabled.

## First installation / migration

Routine updates do not clone an absent installation or silently replace an unrelated service. After the owner promotes the implementation to `master`, provision the two separate checkouts on the Pi:

```sh
git clone --branch master https://github.com/jasouzax/jasouzax.github.io.git /home/jason/jazu-master
git clone --branch staging https://github.com/jasouzax/jasouzax.github.io.git /home/jason/jazu-staging
```

Keep the existing ignored content/media, ready `build/` programs, repository hubs, API data, browser profiles and durable pipeline records. Production's private configuration is `/home/jason/jazu-master/.server/server.json`; change old container paths such as `/data/...` to the actual Pi paths. Set the engine working directory to `/home/jason/jazu-master`, repository storage to `.server/repos` and durable state to `.server/state`. Before starting the new service, discard regenerable `state/runtime`, `state/ci` and `state/mirror_src` checkouts from the old container: their Git origins/alternates can still reference `/data/repos`. Retain the published mirror and durable records. Staging uses its independent Docker state. Retire old installations only after verifying their replacements and obtaining cleanup authorization; preserve unique private files and user data.

The configured `~/.config/jazu/{production,staging}-{cloud,agent}.env` paths can be references to the existing private host files; secret values do not need copying. The production service loads both existing profiles through `EnvironmentFile`. Review/install `docs/src/server/jazu.service.example`, then run `sudo systemctl daemon-reload`. The updater can build and start the installed but inactive service.

Stop the old containers that own the production listener/browser connection only at cutover, after preparing its source checkout, data paths and service. Then run `node update home`, verify the LAN and production link, and run `node update staging`. Retain the old containers for manual recovery. Switch staging's Tunnel origin only after the new staging node is ready. Check both sites and their node/CI pages before retiring old containers.

An update does not merge or push branches. The owner manages `master`. `node update home` uses the current remote `master`; `node update staging` uses remote `staging`. Cloudflare Worker changes use the reviewed infrastructure workflow and its existing Terraform state.


## Live node selection

Each node signs its ID and selected roles in its Worker upgrade URL. The Hub keeps that registration in its hibernating socket attachment. Duplicate node IDs, exclusive role conflicts and duplicate published API IDs are refused with the holder's name. Nodes never replace one another silently.

Versioned Node APIs also retain durable id ownership across disconnection and process restarts. Preserve `.server/apis/registry-revision.json` with the API supervisor state. Restored APIs register before node readiness; a confirmed conflict aborts startup, while a temporary cloud outage allows the LAN service to run and reconciles the pending catalog. An unused API role makes no catalog requests until its first deployment. Deployment claims an id before activation, and stopping its final version releases it. Gateway requests target the registered node's configured origin and never fall through to another machine. Custom API responses use a separate public API origin, while supervisor controls remain on the website.

The owner's Sessions panel lists connected nodes. Selecting one reconnects the tab with an explicit node ID, rejects pending calls on the selected desk connection; independently pinned terminal sessions retain their nodes. File operations, automation state, targeted answers and binary feeds stay with that node; an offline selection never falls through to another machine. API supervisor controls use the deployment-authored `NODE_ORIGINS` map and refuse unknown selections. Terraform generates that public map for configured nodes; the staging root maps `staging` to its isolated origin.


Owner terminals pin their own node connection. At a shell prompt, `switchnet` lists nodes, `switchnet name` switches that terminal, `switchnet -` returns to its previous node, and `onnet name command` runs once without switching. `cd /net/name/path` attaches that terminal to the node at the requested native path. Switching the Sessions selector does not retarget these terminals. Other applications keep raw input handling; network commands are recognized only after the shell prompt marker. Linux Bash and Windows PowerShell provide that marker. The ConPTY helper passes Unicode argument boundaries directly to the chosen executable.

The owner filesystem exposes `/net/{id}` and merges declared repo working trees under `/srv/projects/{project}`. Single-owner writes return to that server. Overlapping files and destructive changes to overlapping directories require an explicit `/net/{id}` path. These mounts are owner-only, survive Hub hibernation, and retain offline node identities instead of silently selecting another server.

## Local Windows node

The Browser service enters its TypeScript runtime through the synchronous `tsx/cjs/api` loader before waiting for Electron readiness. Asynchronous loader registration in Electron's main entry can delay that event on Windows. Native source-relative asset paths remain anchored to their original modules. Static LAN serving loads certificate tooling only when TLS is requested.

Windows stop/restart first asks the authenticated supervisor to stop its children, then stops a remaining task launcher only after checking its installation description. A surviving supervisor is terminated only when its executable and exact runner command match this installation; a PID file alone is insufficient authority. A missing control pipe alone does not mean Task Scheduler has finished. Startup allows up to ten minutes for an initial LAN build and Electron preparation and prints periodic progress with the log path. Readiness must report the current checkout commit, so a surviving old process cannot satisfy restart. A supervisor exit fails early. Disabled tasks and foreign task registrations are reported without changing their startup settings.

From the authored site's checkout in a Windows desktop session:

```powershell
npm.cmd ci
node src/main.ts -nn windows-pc -nabo
node src/main.ts node go windows-pc
```

The default `script` method registers the existing checkout without cloning or switching its branch. Node, Git, npm dependencies and `cloudflared.exe` must already be installed. Existing private `SERVER_AGENT_SECRET` and `ORIGIN_HMAC_SECRET` must match the target Worker; `node new` refuses missing keys. With Cloudflare administration credentials available, enrollment reconciles existing resources, creates the protected origin and starts its connector. Its focused Terraform plan rejects deletions/replacements and does not compile or publish the website or upload media. Without them, registration completes locally and reports the required administrator enrollment step. Existing locally managed tunnels remain untouched; the managed node uses `{id}-server.{domain}`.

Windows installs a per-user Task Scheduler task named `jazu-{id}`, triggered at that user's logon with Interactive/Limited credentials. It starts immediately after enrollment. The Browser role requires the user to stay logged in; it is not a Windows session-zero service. `.server/nodes/{id}/` contains ACL-protected, role-scoped `node.env`, a public runtime config, the tunnel token, supervisor/control files and `node.log`. Cloud credentials and other nodes' SSH credentials are excluded unless a selected role explicitly needs them. The supervisor owns both the node process tree and cloudflared, retries through Task Scheduler after failure, and exposes authenticated local controls for status and shutdown. Repeated creation reuses its task and listener port; outside runner edits and unrelated task-name collisions are rejected.

`node go windows-pc node api` adds a role and refreshes its scoped environment. `node update windows-pc` restarts the installed source in the current checkout without fetching or moving branches. Full disabling uses `node disable --yes` after selecting the node and preserves its files. Manage a Windows node from its own registered site checkout. Linux SSH installations retain their separate boot-service workflow.
