#import <AppKit/AppKit.h>
#include <node_api.h>
#include <stdint.h>

// Chromium's WheelEvent has deltas, but no finger-up boundary. Observe only
// the phases of precise scroll events delivered to this app's key window.
// No coordinates, keys, scroll distances or events from other apps are read.
static id monitor = nil;
static napi_threadsafe_function sink = NULL;
static bool touching = false;

bool arcHasLiveScroll(void) {
  return NSThread.isMainThread && touching;
}

static void emitPhase(napi_env env, napi_value callback, void *context, void *data) {
  if (!env || !callback) return;
  napi_value event, target;
  if (napi_create_uint32(env, (uint32_t)(uintptr_t)data, &event) == napi_ok &&
      napi_get_undefined(env, &target) == napi_ok)
    napi_call_function(env, target, callback, 1, &event, NULL);
}

static void stopPhases(void *unused) {
  if (monitor) [NSEvent removeMonitor:monitor];
  monitor = nil;
  touching = false;
  if (sink) napi_release_threadsafe_function(sink, napi_tsfn_abort);
  sink = NULL;
}

static napi_value startPhases(napi_env env, napi_callback_info info) {
  napi_value callback, name, result;
  size_t argc = 1;
  napi_get_boolean(env, false, &result);
  if (!NSThread.isMainThread || !NSApp || monitor || sink ||
      napi_get_cb_info(env, info, &argc, &callback, NULL, NULL) != napi_ok || argc != 1 ||
      napi_create_string_utf8(env, "Scroll phases", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_threadsafe_function(env, callback, NULL, name, 32, 1, NULL, NULL,
                                     NULL, emitPhase, &sink) != napi_ok) return result;
  napi_unref_threadsafe_function(env, sink);
  monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskScrollWheel
    handler:^NSEvent *(NSEvent *event) {
      if (!event.window.isKeyWindow || !event.hasPreciseScrollingDeltas) return event;
      uintptr_t code = 0;
      if (event.phase & NSEventPhaseBegan) code = 1;
      else if (event.phase & NSEventPhaseEnded) code = 2;
      else if (event.phase & NSEventPhaseCancelled) code = 3;
      else if (event.momentumPhase & NSEventPhaseBegan) code = 4;
      else if (event.momentumPhase & (NSEventPhaseEnded | NSEventPhaseCancelled)) code = 5;
      if (code && sink) {
        touching = code == 1;
        napi_call_threadsafe_function(sink, (void *)code, napi_tsfn_nonblocking);
      }
      return event;
    }];
  if (!monitor || napi_add_env_cleanup_hook(env, stopPhases, NULL) != napi_ok) {
    stopPhases(NULL);
    return result;
  }
  napi_get_boolean(env, true, &result);
  return result;
}

bool registerScrollPhases(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_create_function(env, "scrollPhases", NAPI_AUTO_LENGTH, startPhases, NULL, &handler) == napi_ok &&
      napi_set_named_property(env, exports, "scrollPhases", handler) == napi_ok;
}
