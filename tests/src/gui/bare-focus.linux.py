#!/usr/bin/env python3
"""Live focus/keyboard acceptance on a private Xvfb; run in private mount/network namespaces."""
import ctypes as c
import os
from pathlib import Path
import subprocess
import sys
import time

focus = Path(sys.argv[1]).read_text()
binary = Path(sys.argv[2])
environment = dict(os.environ, DISPLAY=":88", LD_LIBRARY_PATH=str(binary.parent / "lib"))
server = subprocess.Popen([str(binary / "Xvfb"), ":88", "-screen", "0", "800x600x24", "-nolisten", "tcp", "-xkbdir", str(binary.parent / "share/X11/xkb")], env=environment, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
try:
    os.environ["DISPLAY"] = ":88"
    exec(focus.split("d = x.XOpenDisplay(None)")[0])
    d = None
    for _ in range(50):
        d = x.XOpenDisplay(None)
        if d:
            break
        time.sleep(0.1)
    assert d, "Private Xvfb did not start: " + (server.stderr.read().decode() if server.poll() is not None else "display unavailable")
    for name, arguments in [
        ("XMapWindow", [c.c_void_p, c.c_ulong]),
        ("XSync", [c.c_void_p, c.c_int]),
        ("XPending", [c.c_void_p]),
        ("XGetInputFocus", [c.c_void_p, c.POINTER(c.c_ulong), c.POINTER(c.c_int)]),
    ]:
        getattr(x, name).argtypes = arguments
    window = x.XCreateSimpleWindow(d, x.XDefaultRootWindow(d), 10, 10, 400, 300, 0, 0, 0)
    x.XSelectInput(d, window, 1)
    x.XMapWindow(d, window); x.XSync(d, 0)
    subprocess.run(["python3", "-c", focus, str(window)], env=environment, check=True, timeout=5)
    focused = c.c_ulong(); revert = c.c_int()
    x.XGetInputFocus(d, c.byref(focused), c.byref(revert))
    assert focused.value == window, "Keyboard focus did not reach the native window"
    subprocess.run([str(binary / "xdotool"), "key", "a"], env=environment, check=True, timeout=5)
    x.XSync(d, 0)
    types = []
    while x.XPending(d):
        event = Event(); x.XNextEvent(d, c.byref(event)); types.append(event.property.type)
    assert 33 in types, "WM_TAKE_FOCUS was not delivered"
    assert 2 in types, "Native window did not receive the typed key"
    x.XDestroyWindow(d, window); x.XCloseDisplay(d)
    print("PASS: bare X input focus, WM_TAKE_FOCUS and real typed key delivery")
finally:
    server.terminate()
    server.communicate(timeout=5)
