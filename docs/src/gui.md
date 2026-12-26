# Local Electron workspace

From an authored workspace containing `content/` and `config.json`, run:

```sh
jazu gui
```

`jazu gui login` (`-gl`, `--gui-login`) requires the local host login on every page. It starts the local cloud even when static serving is configured. `jazu serve login` (`-sl`, `--serve-login`) applies the same mode to LAN browsers; it cannot be combined with `serve static`. Chaining `serve` with `gui login` also gates that shared listener. Leading `login` and `debug` words may be combined before Electron arguments.

Before login only the unblurred background and the locked username/password dialog are visible or available to assistive technology; page payloads return 401. Signing in fetches a fresh authenticated page and reveals its chrome with entrance animations in the same document, preserving the background. Signing out locks it again with no guest action. LAN certificate fingerprints stay in CLI output; native certificate pinning remains active.

Developer tools: `jazu gui debug` (or `-gb`) docks them on the right of the desktop window (no extra window), and F12 or Ctrl+Shift+I toggles them; other words after `gui` still go to Electron. For source development use `node src/main.ts gui`; `node src/main.ts build` creates the native application. Keep its adjacent `runtime` directory with the executable. The desktop serves its document through the local HTTPS authentication backend and automatically starts local API, Browser and Editor services, plus its filesystem, clipboard and terminal bridge on this device. Content editing uses the existing owner session and local editor transaction checks. Host Computer appears at the root of Computes, outside virtual routers and other computers; Windows drives are its child filesystems. Native discovery retries when authentication changes, including a first request denied before login, and discards responses from an earlier identity. It does not require a personal server or a Worker connection. The no-argument restricted host-login desktop remains a separate unfinished component; use the explicit `gui` action.

Choose **Workspace → New Browser Window** (`Ctrl+N`, or `Cmd+N` on macOS) to browse locally. Web links open in these windows. Each window has address, back, forward and reload controls; `Ctrl+L` / `Cmd+L` focuses the address. These windows use the Host Computer's persistent browser profile, separate from the trusted desktop. Embedded native sites and scripts use their owning compute's profile; child computers keep independent snapshots. HTTP, HTTPS and the internal browser pages are supported; native file access belongs to the desktop file/terminal interface. Camera/microphone, notification and clipboard permission requests show a native allow/deny prompt.

Enter `browser://history`, `browser://downloads` or `browser://extensions` in a browser address bar or a native compute's desk window. History supports search, opening a visit, individual removal and confirmed clearing. Downloads lists completed, cancelled and interrupted downloads; removing a record preserves its file. Reload the page to see downloads completed since it was opened. Extensions supports **Load unpacked extension**, enable/disable and removal. Select a folder containing a Manifest V3 `manifest.json`. Enabled extensions load before the first native page on each start; unsupported loads report an error. Electron implements only a [subset of Chrome extension APIs](https://www.electronjs.org/docs/latest/api/extensions), so arbitrary Chrome Web Store extensions are not supported. Active-download controls, bookmarks/settings pages, packed-extension installation in this UI and remote browser-page API integration remain unfinished.

`src/server/browser/native.ts`, exported by the existing automation bundle, owns records and extension operations. It uses the same `records_hub.ts` stores as automation, keyed by the actual Electron session storage directory. Desktop pages reach it through validated `browser_read`, `browser_change` and `browser_install` desktop RPC operations. Standalone internal pages use a separate validated IPC handler pinned to an observed main frame at a recognized `browser:` address; a page cannot select another profile through that handler. Shared contracts live in `shared/browser/data.ts`.

Remote web pages have no desktop host bridge. Their web contents are sandboxed, use context isolation and have no Node integration. The internal-page preload exports no renderer API and runs its page logic only at recognized `browser:` addresses. The trusted toolbar accepts navigation IPC only from its own top-level document. It cannot be replaced by remote navigation. Local files and terminal commands remain available only through the trusted localhost desktop.

On Windows, the app includes a ConPTY terminal helper and starts cmd (set `JAZU_HOST_SHELL` for PowerShell) in your authored workspace. The compiled executable is available on the terminal PATH. Run `jazu node go NAME` / `jazu node update NAME` as in a normal terminal. Each controlling device needs its own private SSH configuration; it is not part of the executable or the browser profile.

Validation: `npm run test:app` runs the graphical checks sequentially because they use desktop focus/clipboard state. `tests/src/gui/browser.test.ts` checks address rules and English/Japanese labels without Electron. The graphical browser check uses local HTTP fixtures, verifies navigation/profile persistence and confirms that web pages cannot obtain the native host bridge.

See [native platform integration](gui/native.md) for filesystem confinement, PTY prerequisites, window-manager/audio adapters, kiosk options and the remaining platform limitations.

## Session mode (startx without a window manager)

When `DISPLAY` is set and no window manager advertises `_NET_SUPPORTING_WM_CHECK`, `gui` covers the primary display, opens `/desk`, embeds other X11 applications into desk windows (`src/gui/wm/bare.ts`), moves keyboard focus with the pointer and adds Network, clock/calendar and Volume menus to the header (`desk/host/tray.ts`). Root launches add `--no-sandbox` to Electron. Requires `xdotool`, `xwininfo`, `xprop`, `xkill`, NetworkManager (`nmcli`) and PipeWire (`wpctl`). Native windows paint above page content; only header menus make them step aside. A Wi-Fi password is passed to `nmcli` as an argument, visible in the process list while connecting.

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

Open the account menu and choose **Login with username**. ADMIN receives the existing owner role; USER receives the existing client role. Configured credentials start the local HTTPS authentication backend even when the site defaults to static serving. In the GUI, only a signed-in ADMIN can use the native filesystem/terminal bridge. A USER login does not grant operating system access. Changing or removing a credential invalidates its sessions after restarting the service.

UID 0 ignores these entries and retains OS account authentication. Without either entry, the local backend uses the existing host identity behavior. These accounts are local placeholders and are not provisioned into deployed Workers. Account login does not make all authored public pages private.
