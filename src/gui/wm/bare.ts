/* A bare X server (startx with no window manager): the desktop itself lists and places top-level windows. */
import type { Native_Rect, Native_Window } from "../../../shared/host/desktop.ts"
import type { Command } from "./command.ts"

// A bare X session has no WM to deliver ICCCM's WM_TAKE_FOCUS message.
// Firefox and other toolkit clients need that notification as well as X input
// focus. Xlib is loaded through Python's standard ctypes, without python-xlib.
const focus_program = String.raw`
import ctypes as c, sys
x = c.CDLL('libX11.so.6')
class Property(c.Structure):
    _fields_ = [('type', c.c_int), ('serial', c.c_ulong), ('send_event', c.c_int), ('display', c.c_void_p), ('window', c.c_ulong), ('atom', c.c_ulong), ('time', c.c_ulong), ('state', c.c_int)]
class Client(c.Structure):
    _fields_ = [('type', c.c_int), ('serial', c.c_ulong), ('send_event', c.c_int), ('display', c.c_void_p), ('window', c.c_ulong), ('message_type', c.c_ulong), ('format', c.c_int), ('data', c.c_long * 5)]
class Event(c.Union):
    _fields_ = [('property', Property), ('client', Client), ('pad', c.c_long * 24)]
for name, args, result in [
    ('XOpenDisplay', [c.c_char_p], c.c_void_p),
    ('XDefaultRootWindow', [c.c_void_p], c.c_ulong),
    ('XCreateSimpleWindow', [c.c_void_p, c.c_ulong, c.c_int, c.c_int, c.c_uint, c.c_uint, c.c_uint, c.c_ulong, c.c_ulong], c.c_ulong),
    ('XInternAtom', [c.c_void_p, c.c_char_p, c.c_int], c.c_ulong),
    ('XSelectInput', [c.c_void_p, c.c_ulong, c.c_long], c.c_int),
    ('XChangeProperty', [c.c_void_p, c.c_ulong, c.c_ulong, c.c_ulong, c.c_int, c.c_int, c.c_void_p, c.c_int], c.c_int),
    ('XNextEvent', [c.c_void_p, c.POINTER(Event)], c.c_int),
    ('XSetInputFocus', [c.c_void_p, c.c_ulong, c.c_int, c.c_ulong], c.c_int),
    ('XSendEvent', [c.c_void_p, c.c_ulong, c.c_int, c.c_long, c.POINTER(Event)], c.c_int),
    ('XDestroyWindow', [c.c_void_p, c.c_ulong], c.c_int),
    ('XCloseDisplay', [c.c_void_p], c.c_int),
]:
    fn = getattr(x, name); fn.argtypes = args; fn.restype = result
d = x.XOpenDisplay(None)
if not d: raise RuntimeError('Cannot open the X display for keyboard focus')
root = x.XDefaultRootWindow(d)
w = int(sys.argv[1], 0)
atom = lambda name: x.XInternAtom(d, name.encode(), 0)
temporary = x.XCreateSimpleWindow(d, root, 0, 0, 1, 1, 0, 0, 0)
x.XSelectInput(d, temporary, 1 << 22)
value = c.c_ubyte(0)
x.XChangeProperty(d, temporary, atom('_JAZU_FOCUS_TIME'), atom('INTEGER'), 8, 0, c.byref(value), 1)
event = Event(); x.XNextEvent(d, c.byref(event))
timestamp = event.property.time
x.XSetInputFocus(d, w, 2, timestamp)
event = Event(); event.client.type = 33; event.client.display = d; event.client.window = w
event.client.message_type = atom('WM_PROTOCOLS'); event.client.format = 32
event.client.data[0] = atom('WM_TAKE_FOCUS'); event.client.data[1] = timestamp
x.XSendEvent(d, w, 0, 0, c.byref(event))
active = c.c_ulong(w)
x.XChangeProperty(d, root, atom('_NET_ACTIVE_WINDOW'), atom('WINDOW'), 32, 0, c.byref(active), 1)
x.XDestroyWindow(d, temporary); x.XCloseDisplay(d)
`

export async function focus_bare(run: Command, id: string): Promise<void> {
    if (!/^(?:[1-9][0-9]{0,15}|0x[\da-fA-F]{1,16})$/.test(id) || BigInt(id) === 0n) throw new Error("Invalid native focus window")
    await run("python3", ["-c", focus_program, id])
}

export function bare_children(tree: string): Native_Window[] {
    // Unnamed helper windows and windows without WM_CLASS are not applications.
    return tree.split("\n").flatMap(line => {
        const match = /^\s+(0x[\da-f]+) (?:"(.*)"|\(has no name\)): \((?:"(?:[^"]*)" "([^"]*)")\)\s+(\d+)x(\d+)[+-]-?\d+[+-]-?\d+\s+\+(-?\d+)\+(-?\d+)/i.exec(line)
        return match && match[2] !== "JAZU input" && +match[4] > 1 && +match[5] > 1 ? [{ id: match[1], title: match[2] ?? "", app: match[3], width: +match[4], height: +match[5], x: +match[6], y: +match[7] }] : []
    })
}

export class Bare_Manager {
    constructor(readonly run: Command, readonly hidden: ReadonlyMap<string, string> = new Map()) {}
    async windows(): Promise<Native_Window[]> {
        const candidates = bare_children(await this.run("xwininfo", ["-root", "-children"])).slice(0, 128)
        const listed = await Promise.all(candidates.map(async item => {
            // A window may close between the listing and this query.
            const detail = await this.run("xwininfo", ["-id", item.id]).catch(() => "")
            const shown = detail.includes("IsViewable") || this.hidden.has(item.id) && detail.includes("IsUnMapped")
            // Override-redirect windows are menus and tooltips; they place themselves.
            return shown && /Override Redirect State: no/.test(detail) ? item : null
        }))
        return listed.filter(item => item !== null)
    }
    async act(action: "place" | "focus" | "window_close", id: string, rect?: Native_Rect): Promise<void> {
        if (action === "place") {
            await this.run("xdotool", ["windowmove", id, String(rect!.x), String(rect!.y)])
            await this.run("xdotool", ["windowsize", id, String(rect!.width), String(rect!.height)])
        } else if (action === "focus") {
            await this.run("xdotool", ["windowraise", id])
            await focus_bare(this.run, id)
        // Without a window manager there is no polite close request; this disconnects the owning client.
        } else await this.run("xkill", ["-id", id])
    }
}
