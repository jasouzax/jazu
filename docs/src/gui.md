# Local Electron workspace

From an authored workspace containing `content/` and `config.json`, run:

```sh
jazu gui
```

`jazu gui login` (`-gl`, `--gui-login`) requires the local host login on every page. It starts the local cloud even when static serving is configured. `jazu serve login` (`-sl`, `--serve-login`) applies the same mode to LAN browsers; it cannot be combined with `serve static`. Chaining `serve` with `gui login` also gates that shared listener. Leading `login` and `debug` words may be combined before Electron arguments.

Before login only the unblurred background and the locked username/password dialog are visible or available to assistive technology; page payloads return 401. Signing in fetches a fresh authenticated page and reveals its chrome with entrance animations in the same document, preserving the background. Signing out locks it again with no guest action. LAN certificate fingerprints stay in CLI output; native certificate pinning remains active.

Developer tools: `jazu gui debug` (or `-gb`) docks them on the right of the desktop window (no extra window), and F12 or Ctrl+Shift+I toggles them; other words after `gui` still go to Electron. For source development use `node src/main.ts gui`; `node src/main.ts build` creates the native application. Keep its adjacent `runtime` directory with the executable. The desktop serves its document through the local HTTPS authentication backend and automatically starts local API, Browser and Editor services, plus its filesystem, clipboard and terminal bridge on this device. Content editing uses the existing owner session and local editor transaction checks. Host Computer appears at the root of Computes, outside virtual routers and other computers; Windows drives are its child filesystems. Native discovery retries when authentication changes, including a first request denied before login, and discards responses from an earlier identity. It does not require a personal server or a Worker connection. The no-argument restricted host-login desktop remains a separate unfinished component; use the explicit `gui` action.

Choose **Workspace → New Browser Window** (`Ctrl+N`, or `Cmd+N` on macOS) to open `browser:///` inside the desk. Web links and website popups also open desk windows. Host Computer and its children embed sandboxed Chromium views with independent persistent profiles; different profiles can be embedded simultaneously. Child browser access does not require a virtual LAN lease. HTTP access to a remote BROWSER service continues to use its frame stream. Bare domains use HTTPS, while localhost and 127.0.0.1 use HTTP. File names retain file-opening behavior.

Focusing a browser selects its owning compute. Selecting another compute focuses an existing browser belonging to it, or releases the previous browser's focus. Browser ownership survives navigation and internal pages. Native mouse-down activation selects the desk window; programmatic Chromium focus events never echo back as desk selections, so delayed parent events cannot steal a new popup's focus. The window-head **Download** export action is hidden in GUI mode; ordinary website downloads save unique filenames in the OS Downloads directory without a native Save dialog. Browser right-click menus use the folder viewer's theme and keyboard conventions.

Website alert, confirm, prompt and supported permission requests use the same HTML dialog presentation as login. File uploads and unpacked-extension selection use temporary desk windows backed by the existing Host filesystem and folder viewer. Closing or navigating the source cancels its pending interaction; temporary pickers are excluded from saved desktop groups.

Split a native website window and choose **Edit** in the child to embed Chromium DevTools for the parent's existing live page. The inspector uses the same native bounds, visibility and focus bridge as the website; it opens no extra OS window or duplicate website. Parent navigation keeps the inspector attached. Switching the child to View or closing it disposes the inspector while preserving the parent; replacing or closing the parent releases its inspector too. Chromium has one DevTools frontend per page, so a newer Edit split replaces an older inspector for that parent. HTTP clients retain the automation service's streamed DevTools.

The Default theme uses the same live Bayer-dithered contour/globe renderer as the website. A cached slow-rendering measurement lowers quality on subsequent starts; it does not pin the GUI to its static poster. See [background quality and fallback behavior](../content/theme.md#existing-themes).

### Picker compatibility

Standard HTML file and directory upload inputs use Chromium's intercepted chooser and real native file selection. Electron 45.8.2 is required for the directory-enumeration fix. TEMPORARY-CHECKPOINT: `src/gui/host/views.ts` disables `FileSystemAccessLocal` in embedded website views because Chromium 156 cannot intercept the newer File System Access open/save/directory pickers. Remove this restriction when native picker callbacks can return real handles through the desk chooser. Sites may use ordinary upload inputs instead; OPFS remains enabled. These APIs remain available in the trusted desktop, where existing connected-folder flows retain their own permission behavior.

Enter `browser://history`, `browser://downloads` or `browser://extensions` in a browser address bar or a native compute's desk window. History supports search, opening a visit, individual removal and confirmed clearing. Downloads lists completed, cancelled and interrupted downloads; removing a record preserves its file. Reload the page to see downloads completed since it was opened. Extensions supports **Load unpacked extension**, enable/disable and removal. Select a folder containing a Manifest V3 `manifest.json`. Enabled extensions load before the first native page on each start; unsupported loads report an error. Electron implements only a [subset of Chrome extension APIs](https://www.electronjs.org/docs/latest/api/extensions), so arbitrary Chrome Web Store extensions are not supported. Active-download controls, bookmarks/settings pages, packed-extension installation in this UI and remote browser-page API integration remain unfinished.

`src/server/browser/native.ts`, exported by the existing automation bundle, owns records and extension operations. It uses the same `records_hub.ts` stores as automation, keyed by the actual Electron session storage directory. Desktop pages reach it through validated `browser_read`, `browser_change` and `browser_install` desktop RPC operations. Internal pages loaded in native views use a separate validated IPC handler pinned to an observed main frame at a recognized `browser:` address; a page cannot select another profile through that handler. Shared contracts live in `shared/browser/data.ts`.

Remote web pages have no desktop host bridge. Their web contents are sandboxed, use context isolation and have no Node integration. The browser preload exposes only a narrow synchronous standard-dialog adapter: it cannot read files, run commands or choose a profile. Records IPC remains restricted to recognized internal main frames. `src/gui/browser/interactions.ts` owns native-issued, view-bound tokens for menus, dialogs and file selection; replies expire on navigation/closure, and selected Host paths are validated again before Chromium receives them. Local files and terminal commands remain available only through the trusted localhost desktop.

On Windows, the app includes a ConPTY terminal helper and starts cmd (set `JAZU_HOST_SHELL` for PowerShell) in your authored workspace. The compiled executable is available on the terminal PATH. Run `jazu node go NAME` / `jazu node update NAME` as in a normal terminal. Each controlling device needs its own private SSH configuration; it is not part of the executable or the browser profile.

Validation: `npm run test:app` runs the graphical checks sequentially because they use desktop focus/clipboard state. `tests/src/gui/browser.test.ts` checks address rules and English/Japanese labels without Electron. `tests/src/gui/browser.smoke.ts` exercises the real desk with isolated local website, upload, extension and download fixtures, including Host/child profiles and the absence of extra OS browser windows.

See [native platform integration](gui/native.md) for filesystem confinement, PTY prerequisites, window-manager/audio adapters, kiosk options and the remaining platform limitations.

## Session mode (startx without a window manager)

When `DISPLAY` is set and no window manager advertises `_NET_SUPPORTING_WM_CHECK`, `gui` covers the primary display, opens `/desk`, embeds other X11 applications into desk windows (`src/gui/wm/bare.ts`), moves keyboard focus with the pointer and adds Network, clock/calendar and Volume menus to the header (`desk/host/tray.ts`). The shared Electron launcher (`src/cli/electron.ts`) adds `--no-sandbox` for Linux UID 0 to both the desktop and Browser services; other users retain Electron's sandbox defaults. Native window handling requires `xdotool`, `xwininfo`, `xprop`, `xkill`, Python 3 and Xlib. Bare-X focus sets X input focus and delivers ICCCM `WM_TAKE_FOCUS` with a server timestamp, so toolkit applications receive keyboard input as well as mouse events. Native windows paint above page content; only header menus make them step aside.

Network operations stay with a running NetworkManager when available. Other Linux systems use `ip -j address show` for interface/address status and the running supplicant's `wpa_cli` control socket for wireless status, saved profiles and open/WPA-PSK connections. `iw dev` assists wireless interface discovery; `wpa_cli interface` also discovers interfaces. IP-only systems still show their interfaces without offering unavailable Wi-Fi controls. New supplicant profiles are session-local; existing configuration files are not rewritten. Enterprise and WPA3-only networks use preconfigured supplicant profiles. DHCP tries installed `dhcpcd`, `dhclient`, then `udhcpc`; missing controllers and failed commands produce errors. NetworkManager passwords and supplicant PSKs are passed as arguments and may be visible in the process list while connecting.

Apps and Devices share collapsible groups with icons and outlined child rows. Devices groups are Bluetooth, Disks and USB, including an explicit empty state. Host terminals display a localized title while retaining their internal `pid:` URI: that number belongs to the desk process table, not the host OS. Host/server shell routing does not wait for the browser WASM shell bundle.

Audio controls require a working PipeWire/WirePlumber user session. CLI action workers preserve `XAUTHORITY`, `PIPEWIRE_RUNTIME_DIR`, `PIPEWIRE_REMOTE` and `PULSE_SERVER` alongside the existing display, runtime and D-Bus environment. This preserves access to an existing session; it does not start audio daemons. On Bosean, run `hardware session root` and evaluate `hardware env` before starting X. To diagnose an unavailable audio session from its xterm, collect:

```sh
printf 'XDG=%s PW=%s REMOTE=%s\n' "$XDG_RUNTIME_DIR" "$PIPEWIRE_RUNTIME_DIR" "$PIPEWIRE_REMOTE"
hardware status
ls -l /run/user/$(id -u)
wpctl status
```

On a minimal Linux system, start the system D-Bus service and device services through the distro's init/hardware service first. Create the user's private `XDG_RUNTIME_DIR` (owned by that user, mode 0700), start their PipeWire/WirePlumber session, and inherit its working `DBUS_SESSION_BUS_ADDRESS`. If no user bus exists, `dbus-run-session -- node src/main.ts gui` creates one for that invocation; it does not start the system bus or audio daemons. Do not point the address at a socket that has not been created.

From an xterm already running under X, change to the authored workspace and run the GUI there, preserving `DISPLAY` and `XAUTHORITY`. For a dedicated desktop, use an executable `~/.xinitrc` that changes to the workspace and ends with `exec dbus-run-session -- node src/main.ts gui` (or `exec node src/main.ts gui` when inheriting the existing user bus), then run `startx` from the local console. A stock `startx` session may start twm, which makes JAZU an application inside that window manager. Replacing the console shell with systemd does not preserve a graphical session in its newly started shells; start X again and launch the GUI inside it. Setting `DISPLAY=:0` alone does not create an X server or grant access to it.

Host password login on Linux needs Python 3, Linux-PAM (`libpam.so.0`), the authentication/account modules used by `/etc/pam.d/login`, and an enabled password for the account running JAZU. A root desktop always requires this login. Installing D-Bus or starting systemd cannot supply missing PAM libraries or policy. Verify optional tray bindings with `python3 -c 'import dbus; from gi.repository import GLib'`; an incomplete `gi` namespace without `gi.repository` is insufficient. A distro session helper must report failed daemon launches rather than treating a missing privilege helper such as `setpriv` as successful startup.

## Header tray

The header menus are rendered hidden (`engine/tags/page/head.tsx`). Every visitor gets Notifications (`desk/site/notice_tray.ts`); `gui` adds clock, volume and a battery readout when one exists (`desk/host/tray.ts`); session mode adds Apps, Network, Devices, shutdown/restart, desktop notifications and application tray icons. Session extras need `python3-dbus`, `python3-gi`, a session bus (`dbus-run-session`), `udisks2`, `bluez` and `usbutils`. Tray icons support StatusNotifierItem activation only: no context menus and no legacy XEmbed icons.

## Input menu

`gui` offers an on-screen US QWERTY keyboard, opened as a desk window with function keys and a character map (`desk/host/keyboard.ts`), and a numpad mouse (`src/gui/input/`). PrtSc saves the primary screen to Pictures and the clipboard. Ctrl+Alt+G opens a 3x3 grid: 1-9 zoom (numpad layout), 0 goes back, `.` left button, Enter right button, `*` middle button, `+`/`-` scroll down/up, Esc closes; it also closes after two idle seconds. In session mode both act on every X11 window through `xdotool`; otherwise only inside the JAZU window. Fcitx 5 or IBus appears in the menu when running.

## Placeholder local accounts

For explicit `node src/main.ts gui` and `node src/main.ts serve` actions running with a nonzero UID (including Windows, where no UID is available), configure either or both entries in the selected private `.env` file:

```dotenv
ADMIN=admin:scrypt$<32 hex salt characters>$<128 hex hash characters>
USER=reader:scrypt$<32 hex salt characters>$<128 hex hash characters>
```

Generate each hash from a hidden password prompt in PowerShell, from the source directory:

```powershell
$password = Read-Host 'Password' -AsSecureString
[pscredential]::new('local', $password).GetNetworkCredential().Password | node --input-type=module -e "import {hash_password} from './src/action/serve/accounts.ts'; let input=''; for await (const chunk of process.stdin) input+=chunk; console.log(await hash_password(input.replace(/\r?\n$/, '')))"
```

Copy the emitted hash after the username and colon. Never commit the private file. Usernames accept 1-64 ASCII letters, digits, underscores, dots and hyphens; the two usernames must differ. The credentials are read directly from the selected file (including `--env`), avoiding collisions with the operating system's inherited `USER` variable. No default passwords are created.

Open the account menu and choose **Login with username**. ADMIN receives the existing owner role; USER receives the existing client role. Configured credentials start the local HTTPS authentication backend even when the site defaults to static serving. The pinned Electron window can query its app/desktop mode and keep a native IPC liveness check before login. This public `environment` operation exposes only the session-mode flag; it grants no filesystem, device or shell access. Its footer identity survives sign-out and bridge failures, with the dot reflecting the live native connection. The required-login screen retains the environment indicator while hiding footer navigation and workspace controls. Opening the same address through HTTP remains a website and creates no guest connection for the footer.

In the GUI, only a signed-in ADMIN can use the native filesystem/terminal bridge. A USER login does not grant operating system access. Changing or removing a credential invalidates its sessions after restarting the service.

UID 0 ignores these entries and retains OS account authentication. Without either entry, the local backend uses the existing host identity behavior. These accounts are local placeholders and are not provisioned into deployed Workers. Account login does not make all authored public pages private.
