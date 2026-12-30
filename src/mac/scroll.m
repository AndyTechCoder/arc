#import <AppKit/AppKit.h>
#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "historyTouch.h"

uint32_t arcVideoTarget(NSWindow *window);
uint32_t arcDocumentTarget(NSWindow *window, NSPoint point, bool magnify);
typedef struct {
  uint32_t phase;
  double x;
  double y;
  double time;
  double amount;
  uint32_t owner;
} WheelSample;

@interface ArcSidebarTarget : NSObject
@property(nonatomic) NSRect area;
@property(nonatomic) uint32_t owner;
@end
@implementation ArcSidebarTarget
@end

// Chromium's WheelEvent has deltas, but no finger-up boundary. Observe
// phases in this app only. Line deltas and button releases are read only
// inside the sidebar of the key window. Page events stay with Chromium.
static NSMapTable<NSWindow *, ArcSidebarTarget *> *columns = nil;
static id monitor = nil;
static napi_threadsafe_function sink = NULL;
static bool touching = false;
static __weak NSWindow *touchWindow;
static ArcHistoryTouch touchState;
static __weak NSWindow *historyWindow;
static ArcHistoryWheel historyWheel;
static double sentTravel = NAN;
static bool usingTouches;

static void forgetTouch(void) {
  touchWindow = nil;
  touchState = (ArcHistoryTouch){0};
}

// Chromium's views already accept indirect touches. The monitor observes
// this application's gesture events only. No touch, device identity or
// screen position crosses the process boundary.
static void observeTouch(NSEvent *event) {
  NSWindow *window = event.window;
  if (!window.isKeyWindow || (touchWindow && touchWindow != window)) forgetTouch();
  if (!window.isKeyWindow) return;
  NSPoint point = NSZeroPoint;
  NSUInteger count = 0;
  BOOL began = NO;
  @try {
    for (NSTouch *contact in [event touchesMatchingPhase:NSTouchPhaseAny inView:nil]) {
      if (contact.type != NSTouchTypeIndirect) continue;
      if (contact.phase == NSTouchPhaseCancelled) {
        touchState.cancelled = true;
        return;
      }
      if (!(contact.phase & NSTouchPhaseTouching)) continue;
      if (contact.phase == NSTouchPhaseBegan) began = YES;
      NSPoint p = contact.normalizedPosition;
      point.x += p.x;
      point.y += p.y;
      count++;
    }
  } @catch (NSException *exception) {
    forgetTouch();
    return;
  }
  if (count > 2 || (began && touchState.linked)) {
    touchState.cancelled = true;
    return;
  }
  if (count != 2) {
    if (!touchState.linked) forgetTouch();
    return;
  }
  if (began) touchWindow = window;
  if (touchWindow == window)
    advanceHistoryTouch(&touchState, began, point.x / 2, point.y / 2, event.timestamp);
}

static void sendTravel(double fraction) {
  double amount = isfinite(fraction) ? fraction : 2;
  if (!sink || sentTravel == amount) return;
  WheelSample *sample = calloc(1, sizeof(WheelSample));
  if (!sample) return;
  sample->phase = 16;
  sample->amount = amount;
  if (napi_call_threadsafe_function(sink, sample, napi_tsfn_nonblocking) == napi_ok) {
    sentTravel = amount;
  } else free(sample);
}

static void reportTravel(NSEvent *event, uintptr_t code) {
  if (code == 1) {
    historyWindow = event.window;
    sentTravel = NAN;
    // This is the Mac's “Swipe between pages” preference. Do not stop
    // delivering scroll phases to other gestures such as Space paging.
    historyWheel = (ArcHistoryWheel){.cancelled = !NSEvent.swipeTrackingFromScrollEventsEnabled};
    usingTouches = touchWindow == historyWindow && pairHistoryTouch(&touchState, event.timestamp);
    if (!usingTouches) forgetTouch();
  }
  if (!historyWindow || event.window != historyWindow || code > 2) return;
  if (historyWheel.cancelled) {
    sendTravel(NAN);
    return;
  }
  if (usingTouches) {
    sendTravel(touchWindow == historyWindow && touchState.linked
               ? historyProgress(&touchState, event.isDirectionInvertedFromDevice) : NAN);
    return;
  }
  // Magic Mouse gestures deliver phases but no touches. Chromium uses
  // deltas from the changed phase, excluding the initial and inertial ones.
  if (code == 1) sendTravel(0);
  else if (event.phase == NSEventPhaseChanged)
    sendTravel(advanceHistoryWheel(&historyWheel, event.scrollingDeltaX, event.scrollingDeltaY));
}

static void resetHistory(void) {
  historyWindow = nil;
  historyWheel = (ArcHistoryWheel){0};
  usingTouches = false;
  sentTravel = NAN;
  forgetTouch();
}

bool arcHasLiveScroll(void) {
  return NSThread.isMainThread && touching;
}

static void emitPhase(napi_env env, napi_value callback, void *context, void *data) {
  if ((uintptr_t)data > 5) {
    WheelSample wheel = *(WheelSample *)data;
    free(data);
    if (!env || !callback) return;
    napi_value args[6], target;
    if (napi_create_uint32(env,wheel.phase,&args[0]) == napi_ok &&
        napi_create_double(env,wheel.x,&args[1]) == napi_ok &&
        napi_create_double(env,wheel.y,&args[2]) == napi_ok &&
        napi_create_double(env,wheel.time,&args[3]) == napi_ok &&
        napi_create_double(env,wheel.amount,&args[4]) == napi_ok &&
        napi_create_uint32(env,wheel.owner,&args[5]) == napi_ok &&
        napi_get_undefined(env,&target) == napi_ok)
      napi_call_function(env,target,callback,6,args,NULL);
    return;
  }
  if (!env || !callback) return;
  napi_value event, target;
  if (napi_create_uint32(env, (uint32_t)(uintptr_t)data, &event) == napi_ok &&
      napi_get_undefined(env, &target) == napi_ok)
    napi_call_function(env, target, callback, 1, &event, NULL);
}

static void stopPhases(void *unused) {
  if (monitor) [NSEvent removeMonitor:monitor];
  monitor = nil;
  columns = nil;
  touching = false;
  resetHistory();
  if (sink) napi_release_threadsafe_function(sink, napi_tsfn_abort);
  sink = NULL;
}

// The handle comes from the main process. Keep a weak key so closing
// a window never retains its NSView or leaks its input area to a new one.
static napi_value sidebarArea(napi_env env, napi_callback_info info) {
  napi_value args[6], result;
  size_t argc = 6, length = 0;
  void *bytes = NULL, *pointer = NULL;
  uint32_t owner = 0;
  double rect[4];
  napi_get_boolean(env, false, &result);
  if (!NSThread.isMainThread || !columns ||
      napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 6 ||
      napi_get_buffer_info(env,args[0],&bytes,&length) != napi_ok ||
      !bytes || length != sizeof(void *) ||
      napi_get_value_uint32(env,args[1],&owner) != napi_ok) return result;
  for (int i = 0; i < 4; i++) {
    if (napi_get_value_double(env,args[2+i],&rect[i]) != napi_ok || !isfinite(rect[i])) return result;
  }
  memcpy(&pointer,bytes,length);
  NSView *view = (__bridge NSView *)pointer;
  if (!view.window) return result;
  if (rect[2] <= 0 || rect[3] <= 0) {
    [columns removeObjectForKey:view.window];
  } else {
    ArcSidebarTarget *target = [ArcSidebarTarget new];
    target.owner = owner;
    target.area = NSMakeRect(rect[0],rect[1],rect[2],rect[3]);
    [columns setObject:target forKey:view.window];
  }
  napi_get_boolean(env, true, &result);
  return result;
}

static bool sidebarEvent(NSEvent *event) {
  if (!sink || !event.window.isKeyWindow) return false;
  ArcSidebarTarget *column = [columns objectForKey:event.window];
  NSView *view = event.window.contentView;
  if (!column || !view) return false;
  NSPoint p = [view convertPoint:event.locationInWindow fromView:nil];
  if (!view.isFlipped) p.y = NSHeight(view.bounds) - p.y;
  if (!NSPointInRect(p,column.area)) return false;
  BOOL wheel = event.type == NSEventTypeScrollWheel;
  double amount = 0;
  if (wheel) {
    NSEventModifierFlags flags = event.modifierFlags;
    if (flags & (NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption)) return false;
    amount = event.scrollingDeltaX;
    if (!amount && (flags & NSEventModifierFlagShift)) amount = event.scrollingDeltaY;
    if (!amount) return false;
    if (!event.isDirectionInvertedFromDevice) amount = -amount;
  } else {
    if (event.buttonNumber != 3 && event.buttonNumber != 4) return false;
    if (event.type == NSEventTypeOtherMouseDown) return true;
    amount = event.buttonNumber == 3 ? -1 : 1;
  }
  WheelSample *sample = malloc(sizeof(WheelSample));
  if (!sample) return false;
  *sample = (WheelSample){wheel ? 11u : 12u,p.x,p.y,event.timestamp*1000,amount,column.owner};
  if (napi_call_threadsafe_function(sink,sample,napi_tsfn_nonblocking) == napi_ok) return true;
  free(sample);
  return false;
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
  columns = [NSMapTable weakToStrongObjectsMapTable];
  NSEventMask events = NSEventMaskScrollWheel | NSEventMaskOtherMouseDown |
    NSEventMaskOtherMouseUp | NSEventMaskMagnify | NSEventMaskGesture;
  monitor = [NSEvent addLocalMonitorForEventsMatchingMask:events
    handler:^NSEvent *(NSEvent *event) {
      if (event.type == NSEventTypeGesture) {
        observeTouch(event);
        return event;
      }
      const bool zoom = event.type == NSEventTypeMagnify;
      if (!zoom && (event.type != NSEventTypeScrollWheel || !event.hasPreciseScrollingDeltas))
        return sidebarEvent(event) ? nil : event;
      NSPoint p = event.locationInWindow;
      uint32_t panel = arcDocumentTarget(event.window,p,zoom);
      if (panel && sink) {
        if (!zoom && event.momentumPhase != NSEventPhaseNone) return nil;
        bool end = event.phase & (NSEventPhaseEnded | NSEventPhaseCancelled);
        uint32_t phase = zoom ? ((event.phase & NSEventPhaseBegan) ? 20u : end ? 21u : 14u)
                              : (end ? 15u : 13u);
        double direction = zoom || event.isDirectionInvertedFromDevice ? 1.0 : -1.0;
        WheelSample *input = malloc(sizeof(WheelSample));
        if (input) {
          *input = (WheelSample){
            phase,
            zoom ? p.x : direction*event.scrollingDeltaX,
            zoom ? event.window.frame.size.height - p.y : direction*event.scrollingDeltaY,
            event.timestamp*1000, zoom && !(event.phase & NSEventPhaseCancelled) ? event.magnification : 0, panel};
          if (napi_call_threadsafe_function(sink,input,napi_tsfn_nonblocking) != napi_ok) free(input);
        }
        return nil;
      }
      uint32_t video = arcVideoTarget(event.window);
      if (zoom) {
        if (!video || !sink) return event;
        // Handle the native event before Chromium turns it into page zoom.
        // Carry the video window number through the async queue, so samples
        // from a closing player cannot resize the next player.
        uint32_t code = (event.phase & NSEventPhaseBegan) ? 17u :
          (event.phase & (NSEventPhaseEnded | NSEventPhaseCancelled)) ? 19u : 18u;
        double amount = (event.phase & NSEventPhaseCancelled) ? 0 : event.magnification;
        WheelSample *input = malloc(sizeof(WheelSample));
        if (input) {
          *input = (WheelSample){code,0,0,event.timestamp*1000,amount,video};
          if (napi_call_threadsafe_function(sink,input,napi_tsfn_nonblocking) != napi_ok) free(input);
        }
        return nil;
      }
      // Only a gesture over our own player can move the floating window.
      // Carry its precise deltas, without observing a global pointer.
      if (video) {
        // Command-wheel belongs to the controls' wheel handler, including
        // precise mice. Do not pan or fling the window during that gesture.
        if (event.modifierFlags & NSEventModifierFlagCommand)
          return event.momentumPhase == NSEventPhaseNone ? event : nil;
        uint32_t phase = 0;
        if (event.phase & NSEventPhaseBegan) phase=6;
        else if (event.phase & NSEventPhaseChanged) phase=7;
        else if (event.phase & NSEventPhaseEnded) phase=8;
        else if (event.momentumPhase & NSEventPhaseBegan) phase=9;
        else if (event.phase & NSEventPhaseCancelled) phase=10;
        if (phase && sink) {
          WheelSample *wheel = malloc(sizeof(WheelSample));
          if (wheel) {
            double direction = event.isDirectionInvertedFromDevice ? 1.0 : -1.0;
            *wheel = (WheelSample){phase,direction*event.scrollingDeltaX,
                                direction*event.scrollingDeltaY, event.timestamp*1000,0,video};
            if (napi_call_threadsafe_function(sink,wheel,napi_tsfn_nonblocking)!=napi_ok) free(wheel);
          }
        }
        return nil;
      }
      if (!event.window.isKeyWindow) return event;
      uintptr_t code = 0;
      if (event.phase & NSEventPhaseBegan) code = 1;
      else if (event.phase & NSEventPhaseEnded) code = 2;
      else if (event.phase & NSEventPhaseCancelled) code = 3;
      else if (event.momentumPhase & NSEventPhaseBegan) code = 4;
      else if (event.momentumPhase & (NSEventPhaseEnded | NSEventPhaseCancelled)) code = 5;
      // Keep native samples inside their begin/end pair, even when the
      // last position arrives together with finger-up. Never consume a wheel.
      if (code != 1) reportTravel(event, code);
      if (code && sink) {
        touching = code == 1;
        napi_call_threadsafe_function(sink, (void *)code, napi_tsfn_nonblocking);
      }
      if (code == 1) reportTravel(event, code);
      else if (code) resetHistory();
      return event;
    }];
  if (!monitor || napi_add_env_cleanup_hook(env, stopPhases, NULL) != napi_ok) {
    stopPhases(NULL);
    return result;
  }
  napi_get_boolean(env, true, &result);
  return result;
}

// AppKit also accounts for the current input device when the preference
// is Automatic. Reading AppleShowScrollBars alone misses that distinction.
static napi_value legacyScrollers(napi_env env, napi_callback_info info) {
  napi_value value;
  napi_get_boolean(env, NSScroller.preferredScrollerStyle == NSScrollerStyleLegacy, &value);
  return value;
}

bool registerScrollPhases(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_create_function(env, "legacyScrollers", NAPI_AUTO_LENGTH, legacyScrollers, NULL, &handler) == napi_ok &&
      napi_set_named_property(env, exports, "legacyScrollers", handler) == napi_ok &&
      napi_create_function(env, "scrollPhases", NAPI_AUTO_LENGTH, startPhases, NULL, &handler) == napi_ok &&
      napi_set_named_property(env, exports, "scrollPhases", handler) == napi_ok &&
      napi_create_function(env, "sidebarArea", NAPI_AUTO_LENGTH, sidebarArea, NULL, &handler) == napi_ok &&
      napi_set_named_property(env, exports, "sidebarArea", handler) == napi_ok;
}
