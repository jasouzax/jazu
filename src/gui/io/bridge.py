# Session bus services for the desktop: freedesktop notifications and StatusNotifierItem tray icons.
# JSON lines go out on stdout; commands arrive on stdin.
import base64, json, struct, sys, zlib
import dbus, dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
NOTIFY, WATCHER, ITEM = "org.freedesktop.Notifications", "org.kde.StatusNotifierWatcher", "org.kde.StatusNotifierItem"
items, last = {}, None

def emit(message):
    print(json.dumps(message), flush=True)

def png(width, height, argb):
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            a, r, g, b = argb[(y * width + x) * 4:(y * width + x) * 4 + 4]
            rows += bytes((r, g, b, a))
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(rows))) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(data).decode()

class Notices(dbus.service.Object):
    counter = 0

    @dbus.service.method(NOTIFY, in_signature="susssasa{sv}i", out_signature="u")
    def Notify(self, app, replaces, icon, summary, body, actions, hints, timeout):
        if not replaces:
            Notices.counter += 1
        number = int(replaces) or Notices.counter
        emit({"type": "notice", "id": number, "title": str(summary or app)[:200], "body": str(body)[:1000]})
        return number

    @dbus.service.method(NOTIFY, in_signature="u")
    def CloseNotification(self, number):
        emit({"type": "closed", "id": int(number)})
        self.NotificationClosed(number, 3)

    @dbus.service.method(NOTIFY, out_signature="as")
    def GetCapabilities(self):
        return ["body", "actions"]

    @dbus.service.method(NOTIFY, out_signature="ssss")
    def GetServerInformation(self):
        return "jazu", "jazu", "1", "1.2"

    @dbus.service.signal(NOTIFY, signature="uu")
    def NotificationClosed(self, number, reason):
        pass

    @dbus.service.signal(NOTIFY, signature="us")
    def ActionInvoked(self, number, action):
        pass

class Watcher(dbus.service.Object):
    @dbus.service.method(WATCHER, in_signature="s", sender_keyword="sender")
    def RegisterStatusNotifierItem(self, service, sender=None):
        owner, path = (sender, str(service)) if service.startswith("/") else (str(service), "/StatusNotifierItem")
        items[owner + path] = (owner, path)
        self.StatusNotifierItemRegistered(owner + path)

    @dbus.service.method(WATCHER, in_signature="s")
    def RegisterStatusNotifierHost(self, service):
        pass

    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature="ss", out_signature="v")
    def Get(self, interface, name):
        return self.GetAll(interface)[name]

    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature="s", out_signature="a{sv}")
    def GetAll(self, interface):
        return {"RegisteredStatusNotifierItems": dbus.Array(list(items), signature="s"), "IsStatusNotifierHostRegistered": True, "ProtocolVersion": dbus.Int32(0)}

    @dbus.service.signal(WATCHER, signature="s")
    def StatusNotifierItemRegistered(self, item):
        pass

def refresh():
    global last
    found = []
    for key, (owner, path) in list(items.items()):
        try:
            if not bus.name_has_owner(owner):
                del items[key]
                continue
            values = dbus.Interface(bus.get_object(owner, path), dbus.PROPERTIES_IFACE).GetAll(ITEM, timeout=1)
            if values.get("Status") == "Passive":
                continue
            entry = {"id": key, "title": str(values.get("Title") or values.get("Id") or "")[:100], "name": str(values.get("IconName", ""))}
            pixmaps = [p for p in values.get("IconPixmap", []) if 0 < p[0] <= 128 and 0 < p[1] <= 128]
            if pixmaps:
                width, height, data = max(pixmaps, key=lambda p: p[0])
                entry["image"] = png(int(width), int(height), bytes(data))
            found.append(entry)
        except dbus.DBusException:
            pass
    if found != last:
        last = found
        emit({"type": "icons", "items": found})
    return True

def command(source, condition):
    line = sys.stdin.readline()
    if not line:
        loop.quit()
        return False
    try:
        request = json.loads(line)
        if request["kind"] == "activate" and request["id"] in items:
            owner, path = items[request["id"]]
            dbus.Interface(bus.get_object(owner, path), ITEM).Activate(0, 0, reply_handler=lambda: None, error_handler=lambda error: None)
        elif request["kind"] in ("invoke", "close"):
            number = int(request["id"])
            if request["kind"] == "invoke":
                notices.ActionInvoked(number, "default")
            notices.NotificationClosed(number, 2)
    except (ValueError, KeyError, dbus.DBusException) as error:
        print(error, file=sys.stderr)
    return True

# Each service is optional: another daemon may already own the name.
def claim(name, make):
    try:
        claimed = dbus.service.BusName(name, bus, do_not_queue=True)
        return claimed, make()
    except dbus.exceptions.NameExistsException:
        print(name + " is already provided", file=sys.stderr)
        return None, None

loop = GLib.MainLoop()
notice_name, notices = claim(NOTIFY, lambda: Notices(bus, "/org/freedesktop/Notifications"))
watcher_name, watcher = claim(WATCHER, lambda: Watcher(bus, "/StatusNotifierWatcher"))
GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, command)
GLib.timeout_add_seconds(2, refresh)
loop.run()
