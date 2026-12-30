#import <AppKit/AppKit.h>
#include <node_api.h>
#include <math.h>
#include <stdint.h>
#include <string.h>

// The key browser window owns the only live subscription. Observe motion,
// never keys, clicks, drags or another application's event contents.
static __weak NSWindow *target;
static id localMotion, outsideMotion;
static napi_threadsafe_function sink;
static NSPoint lastPoint;
static CGFloat reach;
static uint32_t owner;
static uintptr_t generation;

static void stopMotion(void *unused) {
  ++generation;
  if (localMotion) [NSEvent removeMonitor:localMotion];
  if (outsideMotion) [NSEvent removeMonitor:outsideMotion];
  localMotion = outsideMotion = nil;
  target = nil;
  owner = 0;
  if (sink) napi_release_threadsafe_function(sink, napi_tsfn_abort);
  sink = NULL;
}

// AppKit and Electron both deliver on the main thread. A queued call
// reads the latest point, so a busy renderer never receives a backlog.
static void deliver(napi_env env, napi_value callback, void *token, void *unused) {
  if (!env || !callback || (uintptr_t)token != generation || !target.isKeyWindow) return;
  napi_value args[2], receiver;
  if (napi_get_undefined(env, &receiver) != napi_ok ||
      napi_create_double(env, lastPoint.x, &args[0]) != napi_ok ||
      napi_create_double(env, lastPoint.y, &args[1]) != napi_ok) return;
  napi_call_function(env, receiver, callback, 2, args, NULL);
}

static void sample(NSEvent *local) {
  NSWindow *win = target;
  if (!sink || !win.isKeyWindow || !win.isVisible) return;
  NSView *root = win.contentView;
  if (!root) return;
  BOOL own = local.window == win;
  NSPoint p = own ? local.locationInWindow : win.mouseLocationOutsideOfEventStream;
  p = [root convertPoint:p fromView:nil];
  NSRect bounds = root.bounds;
  CGFloat width = NSWidth(bounds), height = NSHeight(bounds);
  p.y = root.isFlipped ? p.y - NSMinY(bounds) : NSMaxY(bounds) - p.y;
  p.x = floor(p.x - NSMinX(bounds));
  p.y = floor(p.y);

  // The only useful motion beyond our window is just to its left.
  // Emit a single exit for a covered edge or a trip across the desktop.
  // A full-screen window can share its five-point strip with the Dock.
  BOOL sharedStrip = (win.styleMask & NSWindowStyleMaskFullScreen) && p.x <= 5;
  if ((!own && p.x >= 0 && !sharedStrip) || p.x >= width || p.x < -reach ||
      p.y < 0 || p.y >= (p.x < 0 ? height + 17 : height)) {
    p = NSMakePoint(-reach - 1, -1);
  } else if (p.x > reach + 81) {
    // Movement well inside only needs to arm the next edge crossing.
    p = NSMakePoint(width - 1, 0);
  }
  if (NSEqualPoints(p, lastPoint)) return;
  lastPoint = p;
  napi_call_threadsafe_function(sink, NULL, napi_tsfn_nonblocking);
}

static napi_value monitorEdge(napi_env env, napi_callback_info info) {
  napi_value args[4], result, name;
  size_t argc = 4;
  uint32_t identifier = 0;
  napi_get_boolean(env, false, &result);
  if (!NSThread.isMainThread || !NSApp ||
      napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc < 1 ||
      napi_get_value_uint32(env, args[0], &identifier) != napi_ok || !identifier) return result;
  if (argc == 1) {
    if (identifier == owner) stopMotion(NULL);
    napi_get_boolean(env, true, &result);
    return result;
  }
  void *bytes = NULL, *pointer = NULL;
  size_t length = 0;
  double limit = 0;
  if (argc != 4 || napi_get_buffer_info(env, args[1], &bytes, &length) != napi_ok ||
      !bytes || length != sizeof(pointer) ||
      napi_get_value_double(env, args[2], &limit) != napi_ok || !isfinite(limit) ||
      limit < 1 || limit > 1024) return result;
  memcpy(&pointer, bytes, sizeof(pointer));
  NSView *view = (__bridge NSView *)pointer;
  NSWindow *win = view.window;
  if (!win.isKeyWindow) return result;
  stopMotion(NULL);
  if (napi_create_string_utf8(env, "Sidebar motion", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_threadsafe_function(env, args[3], NULL, name, 1, 1, NULL, NULL,
                                      (void *)generation, deliver, &sink) != napi_ok) return result;
  napi_unref_threadsafe_function(env, sink);
  target = win;
  reach = limit;
  owner = identifier;
  lastPoint = NSMakePoint(NAN, NAN);
  localMotion = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskMouseMoved
      handler:^NSEvent *(NSEvent *event) {
        sample(event);
        return event;
      }];
  // Local mouse events stop at the edge. For a throw past it, only ask
  // our own key window for the pointer relative to its content view.
  outsideMotion = [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskMouseMoved
      handler:^(NSEvent *unused) { sample(nil); }];
  if (!localMotion || !outsideMotion) {
    stopMotion(NULL);
    return result;
  }
  napi_get_boolean(env, true, &result);
  return result;
}

bool registerEdge(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_add_env_cleanup_hook(env, stopMotion, NULL) == napi_ok &&
      napi_create_function(env, "monitorEdge", NAPI_AUTO_LENGTH, monitorEdge, NULL, &handler) == napi_ok &&
      napi_set_named_property(env, exports, "monitorEdge", handler) == napi_ok;
}
