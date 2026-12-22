"""Tiny Freedesktop notification surface for one private dbus-run-session only."""
import json
import os
import sys
from itertools import count

from gi.repository import GLib, Gio

name = "org.freedesktop.Notifications"
path = "/org/freedesktop/Notifications"
info = Gio.DBusNodeInfo.new_for_xml(f"""<node>
  <interface name="{name}">
    <method name="GetServerInformation">
      <arg type="s" direction="out"/><arg type="s" direction="out"/>
      <arg type="s" direction="out"/><arg type="s" direction="out"/>
    </method>
    <method name="GetCapabilities"><arg type="as" direction="out"/></method>
    <method name="Notify">
      <arg type="s"/><arg type="u"/><arg type="s"/><arg type="s"/>
      <arg type="s"/><arg type="as"/><arg type="a{{sv}}"/><arg type="i"/>
      <arg type="u" direction="out"/>
    </method>
    <method name="CloseNotification"><arg type="u"/></method>
    <signal name="ActionInvoked"><arg type="u"/><arg type="s"/></signal>
    <signal name="NotificationClosed"><arg type="u"/><arg type="u"/></signal>
  </interface>
</node>""")
ids = count(1)
open_ids = set()
loop = GLib.MainLoop()


def respond(conn, sender, uri, interface, method, params, call):
    if method == "GetServerInformation":
        call.return_value(GLib.Variant("(ssss)", ("Test", "Test", "1.0", "1.2")))
    elif method == "GetCapabilities":
        call.return_value(GLib.Variant("(as)", (["actions", "body"],)))
    elif method == "Notify":
        _, old, _, title, _, actions, _, _ = params.unpack()
        key = old if old in open_ids else next(ids)
        open_ids.add(key)
        call.return_value(GLib.Variant("(u)", (key,)))
        if "default" in actions:
            print(json.dumps({"id": key, "title": title}), flush=True)
    elif method == "CloseNotification":
        close(params.unpack()[0], 3)
        call.return_value(None)


def close(key, reason):
    if key in open_ids:
        open_ids.remove(key)
        bus.emit_signal(None, path, name, "NotificationClosed", GLib.Variant("(uu)", (key, reason)))


def handle(stream, condition):
    line = stream.readline()
    if not line:
        loop.quit()
        return False
    key = int(line)
    if key in open_ids:
        bus.emit_signal(None, path, name, "ActionInvoked", GLib.Variant("(us)", (key, "default")))
        close(key, 2)
    return True


bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
bus.register_object(path, info.interfaces[0], respond, None, None)
result = bus.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
                       "RequestName", GLib.Variant("(su)", (name, 4)), GLib.VariantType.new("(u)"),
                       Gio.DBusCallFlags.NONE, 4000, None)
assert result.unpack() == (1,)
GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, handle)
print(json.dumps({"address": os.environ["DBUS_SESSION_BUS_ADDRESS"]}), flush=True)
loop.run()
