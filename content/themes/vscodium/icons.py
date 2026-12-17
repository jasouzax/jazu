"""Generate the VSCodium theme's original outline icon glyphs (24-unit grid, 1.5 stroke) as <sym> elements."""
import math
from shapely.geometry import LineString, Polygon, Point, box
from shapely.ops import unary_union
from shapely.geometry.polygon import orient

SW = 0.8  # half stroke
def pairs(p): return [(p[i], p[i + 1]) for i in range(0, len(p), 2)] if not isinstance(p[0], tuple) else list(p)
def line(*p): return LineString(pairs(p)).buffer(SW, cap_style=1, join_style=1, resolution=6)
def poly(*p): return Polygon(p).exterior.buffer(SW, join_style=1, resolution=6).union(Polygon(p).buffer(0)) if False else LineString(list(p)+[p[0]]).buffer(SW, join_style=1, cap_style=1, resolution=6)
def pfill(*p): return Polygon(p)
def circ(cx, cy, r): return Point(cx, cy).buffer(r + SW, resolution=24).difference(Point(cx, cy).buffer(max(r - SW, 0.01), resolution=24))
def dot(cx, cy, r=1.1): return Point(cx, cy).buffer(r, resolution=12)
def arc(cx, cy, r, a0, a1, n=24):
    pts = [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
    return LineString(pts).buffer(SW, cap_style=1, join_style=1, resolution=6)
def rrect(x, y, w, h, r=1.5):
    pts = []
    for cx, cy, a in ((x + w - r, y + r, -90), (x + w - r, y + h - r, 0), (x + r, y + h - r, 90), (x + r, y + r, 180)):
        for i in range(7): pts.append((cx + r * math.cos(math.radians(a + 90 * i / 6)), cy + r * math.sin(math.radians(a + 90 * i / 6))))
    return LineString(pts + [pts[0]]).buffer(SW, join_style=1, cap_style=1, resolution=6)
def U(*g): return unary_union(g)

def page(x=5, y=3, w=14, h=18, fold=5):  # outline of a file with a folded corner
    return U(line((x + w - fold, y), (x, y), (x, y + h), (x + w, y + h), (x + w, y + fold), (x + w - fold, y), (x + w - fold, y + fold), (x + w, y + fold)))

ICONS = {}
def icon(name, geom): ICONS[name] = geom
icon("menu", U(line(4, 7, 20, 7), line(4, 12, 20, 12), line(4, 17, 20, 17)))
icon("close", U(line(6, 6, 18, 18), line(18, 6, 6, 18)))
icon("plus", U(line(12, 5, 12, 19), line(5, 12, 19, 12)))
icon("minimize", line(5, 12, 19, 12))
icon("check", line(5, 12.5, 10, 17.5, 19, 7))
icon("chevron_down", line(6, 9, 12, 15, 18, 9))
icon("chevron_up", line(6, 15, 12, 9, 18, 15))
icon("chevron_left", line(15, 6, 9, 12, 15, 18))
icon("chevron_right", line(9, 6, 15, 12, 9, 18))
icon("expand", line(6, 9, 12, 15, 18, 9))
icon("collapse", line(6, 15, 12, 9, 18, 15))
icon("arrow_left", U(line(19, 12, 5, 12), line(11, 6, 5, 12, 11, 18)))
icon("arrow_right", U(line(5, 12, 19, 12), line(13, 6, 19, 12, 13, 18)))
icon("arrow_down", U(line(12, 5, 12, 19), line(6, 13, 12, 19, 18, 13)))
icon("search", U(circ(10, 10, 6), line(14.5, 14.5, 20, 20)))
icon("home", U(line(4, 11, 12, 4, 20, 11), line(6, 10, 6, 20, 18, 20, 18, 10), line(10, 20, 10, 14, 14, 14, 14, 20)))
icon("file", page())
icon("file_new", U(page(), line(12, 11, 12, 17), line(9, 14, 15, 14)))
icon("page", page())
icon("folder", line(3, 6, 3, 19, 21, 19, 21, 8, 11, 8, 9, 6, 3, 6))
icon("folder_open", U(line(3, 19, 3, 6, 9, 6, 11, 8, 19, 8, 19, 11), line(3, 19, 6, 11, 22, 11, 19, 19, 3, 19)))
icon("folder_new", U(line(3, 6, 3, 19, 21, 19, 21, 8, 11, 8, 9, 6, 3, 6), line(12, 11, 12, 16), line(9.5, 13.5, 14.5, 13.5)))
icon("code", U(line(8, 7, 3, 12, 8, 17), line(16, 7, 21, 12, 16, 17), line(14, 5, 10, 19)))
icon("markdown", U(rrect(3, 6, 18, 12, 2), line(6.5, 15, 6.5, 9, 9, 12, 11.5, 9, 11.5, 15), line(17, 9, 17, 15), line(14.8, 13, 17, 15, 19.2, 13)))
icon("image", U(rrect(3.5, 4.5, 17, 15, 2), line(4, 17, 9, 12, 13, 16, 16, 13, 20, 17), dot(15.5, 9, 1.3)))
icon("video", U(rrect(3, 6, 12, 12, 2), line(15, 11, 21, 8, 21, 16, 15, 13)))
icon("audio_file", U(page(), circ(10.5, 16, 1.6), line(12.1, 16, 12.1, 10, 15, 11)))
icon("view", U(arc(12, 12, 9, 200, 340, 12) if False else line(2.5, 12, 6, 8, 12, 6, 18, 8, 21.5, 12, 18, 16, 12, 18, 6, 16, 2.5, 12), circ(12, 12, 3)))
icon("edit", U(line(4, 20, 5, 15, 16, 4, 20, 8, 9, 19, 4, 20), line(14, 6, 18, 10)))
icon("rename", U(line(4, 20, 5, 15, 16, 4, 20, 8, 9, 19, 4, 20), line(14, 6, 18, 10)))
icon("move", U(line(12, 3, 12, 21), line(3, 12, 21, 12), line(9, 6, 12, 3, 15, 6), line(9, 18, 12, 21, 15, 18), line(6, 9, 3, 12, 6, 15), line(18, 9, 21, 12, 18, 15)))
icon("grip", U(*[dot(x, y, 1.2) for x in (9, 15) for y in (6, 12, 18)]))
icon("disk", U(line(4, 4, 17, 4, 20, 7, 20, 20, 4, 20, 4, 4), line(8, 4, 8, 9, 15, 9, 15, 4), line(8, 20, 8, 14, 16, 14, 16, 20)))
icon("save", U(line(4, 4, 17, 4, 20, 7, 20, 20, 4, 20, 4, 4), line(8, 4, 8, 9, 15, 9, 15, 4), line(8, 20, 8, 14, 16, 14, 16, 20)))
icon("download", U(line(12, 4, 12, 15), line(7, 10, 12, 15, 17, 10), line(4, 20, 20, 20)))
icon("upload", U(line(12, 16, 12, 5), line(7, 10, 12, 5, 17, 10), line(4, 20, 20, 20)))
icon("delete", U(line(4, 7, 20, 7), line(9, 7, 9, 4, 15, 4, 15, 7), line(6, 7, 7, 20, 17, 20, 18, 7), line(10, 11, 10, 16), line(14, 11, 14, 16)))
icon("cut", U(circ(7, 17, 2.6), circ(17, 17, 2.6), line(8.5, 15, 16, 4), line(15.5, 15, 8, 4)))
icon("copy", U(rrect(8, 8, 12, 12, 2), line(16, 8, 16, 5, 6, 5, 4, 7, 4, 16, 8, 16)))
icon("paste", U(rrect(5, 5, 14, 16, 2), rrect(9, 3, 6, 4, 1.2)))
icon("refresh", U(arc(12, 12, 7.5, 40, 340, 28), line(16.6, 5.2, 18, 9.8, 13.5, 9.5)))
icon("account", U(circ(12, 12, 9), circ(12, 10, 3), arc(12, 20.2, 6.2, 215, 325, 12)))
icon("theme", U(circ(12, 12, 9), Point(12, 12).buffer(8.2, resolution=24).intersection(box(12, 0, 24, 24))))
icon("sun", U(circ(12, 12, 4), *[line(12 + 7 * math.cos(math.radians(a)), 12 + 7 * math.sin(math.radians(a)), 12 + 9.5 * math.cos(math.radians(a)), 12 + 9.5 * math.sin(math.radians(a))) for a in range(0, 360, 45)]))
icon("moon", arc(12, 12, 8, 110, 430, 36).union(line(12.5, 4.2, 12.5, 4.2)))
icon("auto", U(circ(12, 12, 9), Point(12, 12).buffer(8.2, resolution=24).intersection(box(12, 0, 24, 24))))
icon("window", U(rrect(3, 5, 18, 14, 2), line(3, 9.5, 21, 9.5)))
icon("window_new", U(rrect(3, 5, 18, 14, 2), line(3, 9.5, 21, 9.5), line(12, 12, 12, 17), line(9.5, 14.5, 14.5, 14.5)))
icon("desk", U(rrect(3, 4, 18, 12, 2), line(8, 20, 16, 20), line(12, 16, 12, 20)))
icon("fullscreen", U(line(4, 9, 4, 4, 9, 4), line(15, 4, 20, 4, 20, 9), line(20, 15, 20, 20, 15, 20), line(9, 20, 4, 20, 4, 15)))
icon("split", U(rrect(3, 4, 18, 16, 2), line(12, 4, 12, 20)))
icon("globe", U(circ(12, 12, 9), line(3, 12, 21, 12), arc(12, 12, 4.2, -90, 90, 20).union(arc(12, 12, 4.2, 90, 270, 20)) if False else U(*[line(12 + 4.2 * math.cos(math.radians(a)) * 1.0, 12 + 9 * math.sin(math.radians(a)), 12 + 4.2 * math.cos(math.radians(a + 10)), 12 + 9 * math.sin(math.radians(a + 10))) for a in range(-90, 270, 10)]), line(4.4, 7.6, 19.6, 7.6), line(4.4, 16.4, 19.6, 16.4)))
icon("star", line(12, 3.5, 14.6, 9.2, 20.8, 9.8, 16.2, 14, 17.5, 20, 12, 17, 6.5, 20, 7.8, 14, 3.2, 9.8, 9.4, 9.2, 12, 3.5))
icon("bookmark", line(6, 3.5, 18, 3.5, 18, 20.5, 12, 16, 6, 20.5, 6, 3.5))
icon("external", U(line(14, 4, 20, 4, 20, 10), line(20, 4, 11, 13), line(18, 14, 18, 20, 4, 20, 4, 6, 10, 6)))
icon("clock", U(circ(12, 12, 9), line(12, 7, 12, 12, 15.5, 14)))
icon("filter", line(3, 5, 21, 5, 14, 13, 14, 20, 10, 18, 10, 13, 3, 5))
icon("cloud", line(7, 18, 17, 18, 20.5, 14.5, 17.5, 11, 17, 11, 15.5, 7, 11, 6.5, 8.5, 10.5, 4, 11.5, 3.5, 15.5, 7, 18))
icon("audio", U(line(4, 9, 8, 9, 13, 5, 13, 19, 8, 15, 4, 15, 4, 9), arc(14, 12, 4, -50, 50, 8), arc(14, 12, 7.5, -50, 50, 8)))
icon("mute", U(line(4, 9, 8, 9, 13, 5, 13, 19, 8, 15, 4, 15, 4, 9), line(16, 9, 21, 15), line(21, 9, 16, 15)))
icon("pause", U(line(8, 5, 8, 19), line(16, 5, 16, 19)))
icon("briefcase", U(rrect(3, 7, 18, 13, 2), line(9, 7, 9, 4, 15, 4, 15, 7), line(3, 13, 21, 13)))
icon("work", U(rrect(3, 7, 18, 13, 2), line(9, 7, 9, 4, 15, 4, 15, 7), line(3, 13, 21, 13)))
icon("project", U(rrect(3, 4, 18, 16, 2), line(3, 9, 21, 9), line(9, 9, 9, 20)))
icon("blog", U(page(), line(9, 12, 15, 12), line(9, 16, 15, 16)))
icon("location", U(arc(12, 10, 6, 150, 390, 24), line(6.8, 13, 12, 21, 17.2, 13), circ(12, 10, 2)))
icon("privacy", U(line(12, 3, 20, 6, 20, 12, 12, 21, 4, 12, 4, 6, 12, 3)))
icon("github", U(circ(12, 12, 9), line(9, 21, 9, 17), line(15, 21, 15, 17)))
icon("file_pdf", U(page(), line(8.5, 15, 15.5, 15)))
icon("file_archive", U(page(), line(11, 7, 11, 12), line(11, 14, 11, 18)))
icon("file_json", U(page(), line(10, 11, 8.5, 13, 10, 15), line(14, 11, 15.5, 13, 14, 15)))
icon("file_script", U(page(), line(9.5, 11, 8, 13, 9.5, 15), line(14.5, 11, 16, 13, 14.5, 15)))
icon("file_web", U(page(), circ(12, 14.5, 3)))
icon("file_style", U(page(), line(8.5, 12, 15.5, 12), line(8.5, 16, 13, 16)))
icon("file_table", U(page(), line(8, 12.5, 16, 12.5), line(8, 16, 16, 16), line(12, 11, 12, 18.5)))
icon("file_video", U(page(), line(9.5, 11.5, 9.5, 16.5, 14.5, 14, 9.5, 11.5)))
icon("file_binary", U(page(), line(9, 12, 9, 17), line(14, 12, 14, 17)))
icon("featured", line(12, 3.5, 14.6, 9.2, 20.8, 9.8, 16.2, 14, 17.5, 20, 12, 17, 6.5, 20, 7.8, 14, 3.2, 9.8, 9.4, 9.2, 12, 3.5))
icon("expertise", U(circ(12, 9, 5), line(8.5, 13, 7, 21, 12, 18.5, 17, 21, 15.5, 13)))
icon("contact", U(rrect(3, 5, 18, 14, 2), line(3.5, 6.5, 12, 13, 20.5, 6.5)))
icon("web", U(circ(12, 12, 9), line(3, 12, 21, 12), arc(12, 12, 4.2, -90, 90, 20).union(arc(12, 12, 4.2, 90, 270, 20)) if False else U(*[line(12 + 4.2 * math.cos(math.radians(a)) * 1.0, 12 + 9 * math.sin(math.radians(a)), 12 + 4.2 * math.cos(math.radians(a + 10)), 12 + 9 * math.sin(math.radians(a + 10))) for a in range(-90, 270, 10)]), line(4.4, 7.6, 19.6, 7.6), line(4.4, 16.4, 19.6, 16.4)))
icon("lang:en", U(circ(12, 12, 9), line(3, 12, 21, 12), arc(12, 12, 4.2, -90, 90, 20).union(arc(12, 12, 4.2, 90, 270, 20)) if False else U(*[line(12 + 4.2 * math.cos(math.radians(a)) * 1.0, 12 + 9 * math.sin(math.radians(a)), 12 + 4.2 * math.cos(math.radians(a + 10)), 12 + 9 * math.sin(math.radians(a + 10))) for a in range(-90, 270, 10)]), line(4.4, 7.6, 19.6, 7.6), line(4.4, 16.4, 19.6, 16.4)))
icon("ai", U(line(12, 3, 14, 10, 21, 12, 14, 14, 12, 21, 10, 14, 3, 12, 10, 10, 12, 3)))


# ---- language glyphs for the file tree and tabs (hex codepoints U+E1xx; coloured in CSS, see files.scss) ----
LANG = {}
def lang(code, geom): LANG[code] = geom
def S(x, y, k=1.0):  # a hand-drawn "S" centred at (x, y)
    pts = [(2.6, -3.6), (0.6, -4.6), (-1.8, -3.8), (-2.2, -1.4), (0.2, 0.2), (2.6, 1.8), (2.2, 4.0), (-0.4, 4.8), (-2.6, 3.4)]
    return line(*[(x + px * k, y + py * k) for px, py in pts])
lang("e100", U(line(8.5, 7, 3, 12, 8.5, 17), line(15.5, 7, 21, 12, 15.5, 17)))
lang("e101", U(line(9.5, 4, 7.5, 20), line(16.5, 4, 14.5, 20), line(4, 9, 20, 9), line(3.5, 15, 19.5, 15)))
lang("e102", U(line(8.5, 6, 8.5, 15.5, 7.5, 17.5, 5.5, 17.5), S(16, 12, 1.15)))
lang("e103", U(line(3.5, 7, 11.5, 7), line(7.5, 7, 7.5, 18), S(16.5, 12, 1.1)))
lang("e104", U(line(10, 4, 8, 4.8, 8, 10, 5.5, 12, 8, 14, 8, 19.2, 10, 20), line(14, 4, 16, 4.8, 16, 10, 18.5, 12, 16, 14, 16, 19.2, 14, 20)))
lang("e105", U(rrect(4.5, 3.5, 10.5, 10, 3), rrect(9, 10.5, 10.5, 10, 3), dot(8.3, 7.2, 1.1), dot(15.7, 16.8, 1.1)))
lang("e106", U(line(3.5, 16.5, 3.5, 7.5, 7.5, 12, 11.5, 7.5, 11.5, 16.5), line(17, 7.5, 17, 16.5), line(14.2, 13.6, 17, 16.5, 19.8, 13.6)))
lang("e107", arc(12.5, 12, 7, 45, 315, 28))
lang("e108", U(arc(9.5, 12, 6, 45, 315, 24), line(15.5, 12, 19.5, 12), line(17.5, 10, 17.5, 14)))
lang("e109", U(line(5, 7, 10.5, 12, 5, 17), line(12.5, 18, 19.5, 18)))
lang("e10a", U(rrect(3.5, 4.5, 17, 15, 2), line(4, 17, 9, 12, 13, 16, 16, 13, 20, 17), dot(15.5, 9, 1.3)))
lang("e10b", U(circ(8, 17, 2.6), circ(16, 15, 2.6), line(10.6, 17, 10.6, 6.5, 18.6, 4.5, 18.6, 15)))
lang("e10c", U(rrect(3, 6, 13, 12, 2), line(16, 10.5, 21, 7.5, 21, 16.5, 16, 13.5)))
lang("e10d", U(page(), line(8.5, 15, 15.5, 15), line(8.5, 11.5, 15.5, 11.5)))
lang("e10e", U(page(), line(12, 3, 12, 11), rrect(10, 11, 4, 5, 1)))
lang("e10f", U(rrect(3, 5, 18, 14, 1.5), line(3, 10, 21, 10), line(3, 14.5, 21, 14.5), line(9, 5, 9, 19), line(15, 5, 15, 19)))
lang("e110", U(page(), line(8.5, 12, 15.5, 12), line(8.5, 15, 15.5, 15), line(8.5, 18, 12.5, 18)))
lang("e111", U(circ(8, 12, 3.3), line(16, 8.5, 16, 15.5), line(14.2, 10.2, 16, 8.5)))
lang("e112", U(line(8, 7, 3, 12, 8, 17), line(16, 7, 21, 12, 16, 17), line(13.8, 5.5, 10.2, 18.5)))

def fmt(v): return ("%.2f" % v).rstrip("0").rstrip(".")
def path(geom):
    geom = geom.simplify(0.04, preserve_topology=True)
    polys = list(geom.geoms) if hasattr(geom, "geoms") else [geom]
    out = []
    for p in polys:
        if p.is_empty or p.area < 0.05: continue
        p = orient(p, sign=1.0)
        for ring in [p.exterior] + list(p.interiors):
            pts = list(ring.coords)[:-1]
            seg = ["%s%s %s" % ("M" if i == 0 else "L", fmt(x * 3.3333 + 20), fmt(y * 3.3333 + 10)) for i, (x, y) in enumerate(pts)]
            out.append(" ".join(seg) + " Z")
    return " ".join(out)

if __name__ == "__main__":
    import sys
    lines = ['        <sym char="[%s]" width="120" path="%s"/>' % (n, path(g)) for n, g in ICONS.items()]
    lines += ['        <sym char="%s" width="120" path="%s"/>' % (c, path(g)) for c, g in LANG.items()]
    open(sys.argv[1], "w").write("\n".join(lines) + "\n")
    print(len(lines), "icons", sum(len(l) for l in lines), "bytes")
