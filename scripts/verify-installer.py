"""Inspect Finder layout on an isolated read-only macOS build mount."""
import plistlib
import re
import struct
import sys
from pathlib import Path


def finder_layout(store, app_name):
    # The disk image builder writes a new .DS_Store per image. Read just
    # its two Finder plist blobs and the two icon coordinates.
    def record(key):
        marker = key + b"blob"
        pos = store.index(marker) + len(marker)
        size = int.from_bytes(store[pos : pos + 4], "big")
        return store[pos + 4 : pos + 4 + size]

    def position(name):
        return struct.unpack_from(">II", record(name.encode("utf-16be") + b"Iloc"))

    window = plistlib.loads(record(b"bwsp"))
    icons = plistlib.loads(record(b"icvp"))
    bounds = tuple(map(int, re.findall(r"-?\d+", window["WindowBounds"])))
    print("Finder window", bounds, "icon size", icons["iconSize"], "text", icons["textSize"])
    actual = (position(app_name), position("Applications"))
    print("Application and Applications link", actual)
    assert bounds[2:] == (800, 427)
    assert actual == ((190, 170), (610, 170))
    assert icons["iconSize"] == 144 and icons["textSize"] == 16
    assert icons["backgroundType"] == 2 and not window["ShowToolbar"]


if __name__ == "__main__":
    mount = Path(sys.argv[1])
    app = mount / "Arc Rebuilt.app"
    assert app.is_dir()
    info = plistlib.loads((app / "Contents" / "Info.plist").read_bytes())
    schemes = {
        scheme
        for item in info["CFBundleURLTypes"]
        for scheme in item.get("CFBundleURLSchemes", [])
    }
    assert {"http", "https", "mailto"} <= schemes, schemes
    supported = {
        uti
        for item in info["CFBundleDocumentTypes"]
        if item.get("CFBundleTypeRole") == "Viewer"
        for uti in item.get("LSItemContentTypes", [])
    }
    assert {"public.html", "public.xhtml", "com.adobe.pdf"} <= supported, supported
    assert (mount / "Applications").resolve(strict=True) == Path("/Applications").resolve(strict=True)
    finder_layout((mount / ".DS_Store").read_bytes(), "Arc Rebuilt.app")
