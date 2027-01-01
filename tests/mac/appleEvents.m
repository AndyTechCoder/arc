// Compiled in the test profile only. Exercise the OS transport by sending
// Apple Events from a worker to this fixture's own PID, never to other apps.
#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#include <node_api.h>
#include <unistd.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

typedef struct {
  napi_async_work work;
  napi_deferred promise;
  char result[1024];
  BOOL placeTab;
  int32_t position;
} Sample;

static NSAppleEventDescriptor *object(uint32_t type, uint32_t form, NSAppleEventDescriptor *key, NSAppleEventDescriptor *owner) {
  NSAppleEventDescriptor *record = [NSAppleEventDescriptor recordDescriptor];
  [record setDescriptor:[NSAppleEventDescriptor descriptorWithTypeCode:type] forKeyword:'want'];
  [record setDescriptor:[NSAppleEventDescriptor descriptorWithEnumCode:form] forKeyword:'form'];
  [record setDescriptor:key forKeyword:'seld'];
  [record setDescriptor:owner ?: NSAppleEventDescriptor.nullDescriptor forKeyword:'from'];
  return [record coerceToDescriptorType:'obj '];
}

static NSAppleEventDescriptor *property(NSAppleEventDescriptor *container, uint32_t key) {
  return object('prop', 'prop', [NSAppleEventDescriptor descriptorWithTypeCode:key], container);
}

static NSAppleEventDescriptor *query(NSAppleEventDescriptor *target, Sample *sample) {
  NSAppleEventDescriptor *event = [NSAppleEventDescriptor appleEventWithEventClass:'core' eventID:'getd'
    targetDescriptor:[NSAppleEventDescriptor descriptorWithProcessIdentifier:getpid()] returnID:-1 transactionID:0];
  [event setParamDescriptor:target forKeyword:'----'];
  NSError *error = nil;
  NSAppleEventDescriptor *reply = [event sendEventWithOptions:NSAppleEventSendWaitForReply|NSAppleEventSendNeverInteract
                                    timeout:6 error:&error];
  NSAppleEventDescriptor *result = [reply paramDescriptorForKeyword:'----'];
  if (!result) {
    NSString *summary = [NSString stringWithFormat:@"No result: %@ / %@",error,reply];
    snprintf(sample->result, sizeof sample->result, "%s", summary.UTF8String);
  }
  return result;
}

// Exercise the SDK's real insertion/location descriptors on our own
// window. Changing a location keeps the same object identity.
static void placeTab(NSAppleEventDescriptor *anchor, Sample *sample) {
  NSAppleEventDescriptor *target = [NSAppleEventDescriptor descriptorWithProcessIdentifier:getpid()];
  NSAppleEventDescriptor *at = NSAppleEventDescriptor.recordDescriptor;
  [at setDescriptor:anchor forKeyword:keyAEObject];
  [at setDescriptor:[NSAppleEventDescriptor descriptorWithEnumCode:kAEAfter] forKeyword:keyAEPosition];
  NSAppleEventDescriptor *attrs = NSAppleEventDescriptor.recordDescriptor;
  [attrs setDescriptor:query(property(anchor,'URL '),sample) forKeyword:'URL '];
  NSAppleEventDescriptor *make = [NSAppleEventDescriptor appleEventWithEventClass:kAECoreSuite eventID:kAECreateElement
    targetDescriptor:target returnID:-1 transactionID:0];
  [make setParamDescriptor:[NSAppleEventDescriptor descriptorWithTypeCode:'tAbB'] forKeyword:keyAEObjectClass];
  [make setParamDescriptor:[at coerceToDescriptorType:typeInsertionLoc] forKeyword:keyAEInsertHere];
  [make setParamDescriptor:attrs forKeyword:'prdt'];
  NSError *error = nil;
  NSAppleEventDescriptor *reply = [make sendEventWithOptions:NSAppleEventSendWaitForReply|NSAppleEventSendNeverInteract
    timeout:6 error:&error];
  NSAppleEventDescriptor *created = [reply paramDescriptorForKeyword:'----'];
  if (created.descriptorType != 'obj ') {
    NSString *summary = [NSString stringWithFormat:@"Could not create: %@ / %@",error,reply];
    snprintf(sample->result,sizeof sample->result,"%s",summary.UTF8String);
    return;
  }
  uint32_t previous = kAEPrevious;
  NSAppleEventDescriptor *index = [NSAppleEventDescriptor descriptorWithDescriptorType:typeRelativeDescriptor bytes:&previous length:4];
  NSAppleEventDescriptor *neighbor = object('tAbB',formRelativePosition,index,created);
  NSAppleEventDescriptor *title = query(property(neighbor,'pnam'),sample);
  if (!title) return;
  NSAppleEventDescriptor *set = [NSAppleEventDescriptor appleEventWithEventClass:kAECoreSuite eventID:kAESetData
    targetDescriptor:target returnID:-1 transactionID:0];
  [set setParamDescriptor:property(created,'loca') forKeyword:keyDirectObject];
  [set setParamDescriptor:[NSAppleEventDescriptor descriptorWithString:@"pinned"] forKeyword:keyAEData];
  [set sendEventWithOptions:NSAppleEventSendWaitForReply|NSAppleEventSendNeverInteract timeout:6 error:&error];
  NSAppleEventDescriptor *where = query(property(created,'loca'),sample);
  if (!where) return;
  snprintf(sample->result,sizeof sample->result,"%s / %s",title.stringValue.UTF8String,where.stringValue.UTF8String);
}

static void setWindowIndex(NSAppleEventDescriptor *window, Sample *sample) {
  // Resolve once to an object ID so the second query addresses the
  // same window after it is no longer frontmost.
  NSAppleEventDescriptor *reference = query(window, sample);
  if (!reference) return;
  NSAppleEventDescriptor *index = property(reference, 'pidx');
  NSAppleEventDescriptor *set = [NSAppleEventDescriptor appleEventWithEventClass:kAECoreSuite eventID:kAESetData
    targetDescriptor:[NSAppleEventDescriptor descriptorWithProcessIdentifier:getpid()] returnID:-1 transactionID:0];
  [set setParamDescriptor:index forKeyword:keyDirectObject];
  [set setParamDescriptor:[NSAppleEventDescriptor descriptorWithInt32:sample->position] forKeyword:keyAEData];
  NSError *error = nil;
  NSAppleEventDescriptor *reply = [set sendEventWithOptions:NSAppleEventSendWaitForReply|NSAppleEventSendNeverInteract
                                     timeout:6 error:&error];
  if (error || [reply paramDescriptorForKeyword:keyErrorNumber].int32Value) {
    NSString *summary = [NSString stringWithFormat:@"Set index failed: %@ / %@", error, reply];
    snprintf(sample->result, sizeof sample->result, "%s", summary.UTF8String);
    return;
  }
  NSAppleEventDescriptor *updated = query(index, sample);
  if (updated) snprintf(sample->result, sizeof sample->result, "%d", updated.int32Value);
}

static void execute(napi_env env, void *data) {
  Sample *sample = data;
  @autoreleasepool {
    @try {
      uint32_t first = 'firs';
      NSAppleEventDescriptor *ordinal = [NSAppleEventDescriptor descriptorWithDescriptorType:'abso' bytes:&first length:4];
      NSAppleEventDescriptor *window = object('WiND','indx',ordinal,nil);
      if (sample->position) {
        setWindowIndex(window, sample);
        return;
      }
      NSAppleEventDescriptor *space = query(property(property(window,'acSp'),'pnam'),sample);
      if (!space) return;
      NSAppleEventDescriptor *tab = query(property(window,'acTa'),sample);
      if (!tab) return;
      if (tab.descriptorType != 'obj ') {
        snprintf(sample->result, sizeof sample->result, "Expected tab reference: %s", tab.description.UTF8String);
        return;
      }
      if (sample->placeTab) {
        placeTab(tab,sample);
        return;
      }
      NSAppleEventDescriptor *title = query(property(tab,'pnam'),sample);
      if (!title) return;
      NSString *text = [NSString stringWithFormat:@"%@ / %@",space.stringValue,title.stringValue];
      snprintf(sample->result, sizeof sample->result, "%s", text.UTF8String);
    } @catch (NSException *exception) {
      snprintf(sample->result, sizeof sample->result, "Exception: %s", exception.description.UTF8String);
    }
  }
}

static void complete(napi_env env, napi_status status, void *data) {
  Sample *sample = data;
  napi_value value;
  napi_create_string_utf8(env, sample->result, NAPI_AUTO_LENGTH, &value);
  napi_resolve_deferred(env, sample->promise, value);
  napi_delete_async_work(env, sample->work);
  free(sample);
}
static napi_value sendSample(napi_env env, Sample *sample) {
  napi_value value, label;
  napi_create_promise(env, &sample->promise, &value);
  napi_create_string_utf8(env, "Browser test", NAPI_AUTO_LENGTH, &label);
  napi_create_async_work(env, NULL, label, execute, complete, sample, &sample->work);
  napi_queue_async_work(env, sample->work);
  return value;
}

static napi_value readPage(napi_env env, napi_callback_info info) {
  Sample *sample = calloc(1, sizeof(Sample));
  size_t count = 1;
  napi_value option;
  bool place = false;
  napi_get_cb_info(env, info, &count, &option, NULL, NULL);
  if (count) napi_get_value_bool(env, option, &place);
  sample->placeTab = place;
  return sendSample(env, sample);
}

static napi_value setFrontIndex(napi_env env, napi_callback_info info) {
  Sample *sample = calloc(1, sizeof(Sample));
  size_t count = 1;
  napi_value position;
  napi_get_cb_info(env, info, &count, &position, NULL, NULL);
  if (count) napi_get_value_int32(env, position, &sample->position);
  return sendSample(env, sample);
}
// A nil hit in Chromium's BridgedContentView delegates window dragging and
// double clicks to the title bar. Only exercise visible, local test windows.
static napi_value titlePoint(napi_env env, napi_callback_info info, BOOL click) {
  napi_value args[2], result;
  size_t count = 2;
  double x, y;
  NSWindow *win = NSThread.isMainThread ? NSApp.keyWindow : nil;
  NSView *view = win.contentView;
  if (!view || !win.isVisible ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 2 ||
      napi_get_value_double(env, args[0], &x) != napi_ok ||
      napi_get_value_double(env, args[1], &y) != napi_ok) {
    napi_get_undefined(env, &result);
    return result;
  }
  NSPoint local = NSMakePoint(x, view.isFlipped ? y : NSHeight(view.bounds) - y);
  NSPoint point = [view convertPoint:local toView:view.superview];
  BOOL ready = NSPointInRect(local, view.bounds) && [view hitTest:point] == nil;
  if (click) {
    // The test selects Zoom only in this process's launch arguments.
    NSString *action = [NSUserDefaults.standardUserDefaults stringForKey:@"AppleActionOnDoubleClick"];
    ready = ready && !win.attachedSheet && [action isEqualToString:@"Maximize"];
    if (ready) {
      // AppKit tracks the press in the native title bar. The extended
      // drag area below it also needs the release with clickCount == 2.
      NSPoint where = [view convertPoint:local toView:nil];
      NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
      for (NSInteger i = 0; i < 4; ++i) {
        BOOL up = i % 2;
        NSEvent *event = [NSEvent mouseEventWithType:up ? NSEventTypeLeftMouseUp : NSEventTypeLeftMouseDown
            location:where modifierFlags:0 timestamp:now - (3 - i) * 0.024
            windowNumber:win.windowNumber context:nil eventNumber:i + 1
            clickCount:i / 2 + 1 pressure:up ? 0 : 1];
        [NSApp postEvent:event atStart:NO];
      }
    }
  }
  napi_get_boolean(env, ready, &result);
  return result;
}

static napi_value titleHit(napi_env env, napi_callback_info info) {
  return titlePoint(env, info, NO);
}

static napi_value titleDoubleClick(napi_env env, napi_callback_info info) {
  return titlePoint(env, info, YES);
}

// Drive the real panel on AppKit turns. In particular, never call cancel:
// synchronously from a V8 inspector evaluation. AppKit can run the
// completion handler and restore the responder before cancel: returns.
static void exerciseFormats(napi_env env, void *data) {
  Sample *sample = data;
  __block int step = 0;
  __block NSMutableArray<NSString *> *readings = nil;
  __block BOOL found = NO;
  __block BOOL cancelled = NO;
  for (int attempt = 0; attempt < 110 && !cancelled; attempt++) {
    usleep(found ? 240000 : 100000);
    dispatch_sync(dispatch_get_main_queue(), ^{
      @autoreleasepool {
        for (NSWindow *window in NSApp.windows) {
          if (![window isKindOfClass:NSSavePanel.class]) continue;
          NSSavePanel *panel = (NSSavePanel *)window;
          NSView *view = panel.accessoryView;
          if (![view isKindOfClass:NSClassFromString(@"ArcSavePageFormat")]) continue;
          if (!found) {
            found = YES;
            readings = [NSMutableArray array];
            return;
          }
          if (step == 3) {
            [panel cancel:nil];
            cancelled = YES;
            return;
          }
          for (NSView *child in view.subviews) {
            if (![child isKindOfClass:NSPopUpButton.class]) continue;
            NSPopUpButton *popup = (NSPopUpButton *)child;
            [popup selectItemAtIndex:step++];
            [popup sendAction:popup.action to:popup.target];
            NSString *value = [NSString stringWithFormat:@"%@|%@", popup.titleOfSelectedItem,
                                panel.nameFieldStringValue];
            [readings addObject:value];
            return;
          }
          [readings addObject:@"Missing pop-up"];
          step = 3;
          return;
        }
      }
    });
  }
  @autoreleasepool {
    NSString *report = cancelled ? [readings componentsJoinedByString:@"\n"] : @"Panel unavailable";
    snprintf(sample->result, sizeof sample->result, "%s", report.UTF8String);
  }
}

// Only cancel the disposable fixture's own image download. This does
// not read other windows' paths or interact with the file system.
static void inspectImageSheet(napi_env env, void *data) {
  Sample *sample = data;
  __block BOOL seen = NO, finished = NO;
  for (int attempt = 0; attempt < 110 && !finished; attempt++) {
    usleep(seen ? 200000 : 100000);
    dispatch_sync(dispatch_get_main_queue(), ^{
      @autoreleasepool {
        for (NSWindow *window in NSApp.windows) {
          if (![window isKindOfClass:NSSavePanel.class] ||
              [window isKindOfClass:NSOpenPanel.class] || !window.visible) continue;
          NSSavePanel *panel = (NSSavePanel *)window;
          NSString *name = panel.nameFieldStringValue;
          if (![name hasPrefix:@"content-pixel"]) continue;
          if (!seen) {
            seen = YES;
            return;
          }
          snprintf(sample->result, sizeof sample->result, "%s|%s",
                   panel.sheetParent ? "sheet" : "panel", name.UTF8String);
          [panel cancel:nil];
          finished = YES;
          return;
        }
      }
    });
  }
}

static napi_value imageSheet(napi_env env, napi_callback_info info) {
  Sample *sample = calloc(1, sizeof(Sample));
  napi_value value, label;
  napi_create_promise(env, &sample->promise, &value);
  napi_create_string_utf8(env, "Image download", NAPI_AUTO_LENGTH, &label);
  napi_create_async_work(env, NULL, label, inspectImageSheet, complete, sample, &sample->work);
  napi_queue_async_work(env, sample->work);
  return value;
}

// This fixture sees only its process's own accessory and has no path or
// save operation. Inspect only the active sheet.
static napi_value pageFormat(napi_env env, napi_callback_info info) {
  Sample *sample = calloc(1, sizeof(Sample));
  napi_value value, label;
  napi_create_promise(env, &sample->promise, &value);
  napi_create_string_utf8(env, "Page formats", NAPI_AUTO_LENGTH, &label);
  napi_create_async_work(env, NULL, label, exerciseFormats, complete, sample, &sample->work);
  napi_queue_async_work(env, sample->work);
  return value;
}

// Exercise our own tracking area's entry and exit without moving the system
// pointer. Each of the three native buttons must remain a mouse target.
static napi_value headerHover(napi_env env, napi_callback_info info) {
  napi_value input, result;
  size_t argc = 1;
  bool over = false, found = false;
  NSWindow *window = NSApp.keyWindow;
  if (window && NSThread.isMainThread &&
      napi_get_cb_info(env, info, &argc, &input, NULL, NULL) == napi_ok && argc == 1 &&
      napi_get_value_bool(env, input, &over) == napi_ok) {
    for (NSView *view in window.contentView.subviews) {
      if (![view isKindOfClass:NSClassFromString(@"ArcRestingButtons")]) continue;
      if (view.trackingAreas.count == 0) break;
      NSEvent *event = [NSEvent enterExitEventWithType:over ? NSEventTypeMouseEntered : NSEventTypeMouseExited
                          location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:window.windowNumber
                          context:nil eventNumber:0 trackingNumber:0 userData:NULL];
      if (over) [view mouseEntered:event]; else [view mouseExited:event];
      found = true;
      NSWindowButton types[] = {NSWindowCloseButton, NSWindowMiniaturizeButton, NSWindowZoomButton};
      for (int i = 0; i < 3; i++) {
        NSButton *button = [window standardWindowButton:types[i]];
        NSPoint p = NSMakePoint(NSMidX(button.frame), NSMidY(button.frame));
        if (!button.enabled || button.hidden || ![button hitTest:p] ||
            (button.alphaValue > 0.99) != over) found = false;
      }
    }
  }
  napi_get_boolean(env, found, &result);
  return result;
}

// The caller checks that the focused widget belongs to the detached
// inspector. Exercise its native traffic light, outside the app menu.
static napi_value closeInspector(napi_env env, napi_callback_info info) {
  napi_value result;
  NSWindow *win = NSThread.isMainThread ? NSApp.keyWindow : nil;
  NSButton *button = [win standardWindowButton:NSWindowCloseButton];
  bool ready = win.isVisible && !win.attachedSheet && button && button.window == win &&
      button.enabled && !button.hidden && button.alphaValue > 0;
  if (ready) [button performClick:nil];
  napi_get_boolean(env, ready, &result);
  return result;
}

static napi_value editorClick(napi_env env, napi_callback_info info) {
  napi_value args[4], result;
  size_t argc = 4;
  uint32_t button = 0;
  double x, y;
  NSWindow *window = NSApp.keyWindow;
  if (!window || !NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc < 2 ||
      napi_get_value_double(env, args[0], &x) != napi_ok ||
      napi_get_value_double(env, args[1], &y) != napi_ok ||
      (argc > 2 && (napi_get_value_uint32(env, args[2], &button) != napi_ok ||
                    (button != 0 && button != 2 && button != 3 && button != 4)))) {
    napi_get_boolean(env, false, &result);
    return result;
  }
  if (argc > 3) {
    // Let AppKit decide whether a click on an exposed edge activates the
    // other window. Only address a visible window in this fixture process.
    int32_t number = 0;
    if (button || napi_get_value_int32(env, args[3], &number) != napi_ok || number < 1 ||
        !(window = [NSApp windowWithWindowNumber:number]) || !window.isVisible ||
        !window.canBecomeKeyWindow || window.isMiniaturized ||
        !NSPointInRect(NSMakePoint(x, y), window.contentView.bounds)) {
      napi_get_boolean(env, false, &result);
      return result;
    }
  }
  NSView *view = window.contentView;
  NSPoint point = [view convertPoint:NSMakePoint(x, view.isFlipped ? y : NSHeight(view.bounds)-y) toView:nil];
  for (int i=0; i<2; i++) {
    NSEvent *event;
    if (button) {
      // AppKit's mouseEventWithType constructor has no button argument.
      // Set the button explicitly in a local Quartz event. Do not
      // post to the desktop or send input outside this fixture.
      // As in Chromium's ui/events/test/cocoa_test_event_utils.mm, the
      // Quartz initializer flips the y axis before it knows the window.
      CGPoint location = CGPointMake(point.x, NSMaxY(NSScreen.screens.firstObject.frame) - point.y);
      CGEventRef mouse = CGEventCreateMouseEvent(NULL,
          i ? kCGEventOtherMouseUp : kCGEventOtherMouseDown, location, (CGMouseButton)button);
      if (!mouse) {
        napi_get_boolean(env, false, &result);
        return result;
      }
      CGEventSetIntegerValueField(mouse, kCGMouseEventClickState, 1);
      CGEventSetIntegerValueField(mouse, kCGMouseEventWindowUnderMousePointer, window.windowNumber);
      CGEventSetIntegerValueField(mouse, kCGMouseEventWindowUnderMousePointerThatCanHandleThisEvent, window.windowNumber);
      CGEventSetFlags(mouse, 0);
      event = [NSEvent eventWithCGEvent:mouse];
      CFRelease(mouse);
      // Quartz's window-number fields alone leave NSEvent.window nil.
      // Like Chromium, set the recipient on this test event only.
      @try {
        if (!event.window) [event setValue:window forKey:@"_window"];
      } @catch (NSException *exception) {
        napi_get_boolean(env, false, &result);
        return result;
      }
      if (!event || event.buttonNumber != button || event.window != window ||
          fabs(event.locationInWindow.x - point.x) > .5 || fabs(event.locationInWindow.y - point.y) > .5) {
        napi_create_string_utf8(env, [[NSString stringWithFormat:@"button %ld window %ld point %@ (expected %ld %@)",
          (long)event.buttonNumber, (long)event.windowNumber, NSStringFromPoint(event.locationInWindow),
          (long)window.windowNumber, NSStringFromPoint(point)] UTF8String], NAPI_AUTO_LENGTH, &result);
        return result;
      }
    } else {
      event = [NSEvent mouseEventWithType:i ? NSEventTypeLeftMouseUp : NSEventTypeLeftMouseDown
        location:point modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:window.windowNumber context:nil eventNumber:i+1 clickCount:1 pressure:i ? 0 : 1];
    }
    // A locally created Quartz event has a zero window number. NSApp
    // drops it even when event.window is set. Deliver it directly to the
    // already verified NSWindow so Cocoa does its own hit testing.
    if (button) [window sendEvent:event];
    else [NSApp sendEvent:event];
  }
  napi_get_boolean(env, true, &result);
  return result;
}
static void fixtureChord(NSWindow *window, NSEventModifierFlags flags, unsigned short code,
                         NSString *characters, NSString *unmodified) {
  for (int i=0; i<2; i++) {
    NSEvent *event = [NSEvent keyEventWithType:i ? NSEventTypeKeyUp : NSEventTypeKeyDown
      location:NSZeroPoint modifierFlags:flags timestamp:NSProcessInfo.processInfo.systemUptime
      windowNumber:window.windowNumber context:nil characters:characters charactersIgnoringModifiers:unmodified
      isARepeat:NO keyCode:code];
    [NSApp sendEvent:event];
  }
}

// Deliver only these three fixed shortcuts to the fixture's own key window.
// The layout cases do not change the Mac's input source.
static napi_value extensionKey(napi_env env, napi_callback_info info) {
  napi_value args[1], result;
  size_t argc = 1;
  int32_t key;
  NSWindow *window = NSApp.keyWindow;
  napi_get_boolean(env, false, &result);
  if (!window || !NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 1 ||
      napi_get_value_int32(env, args[0], &key) != napi_ok) return result;
  switch (key) {
    case 0:
      fixtureChord(window, NSEventModifierFlagOption | NSEventModifierFlagShift, 18, @"⁄", @"!");
      break;
    case 1:
      fixtureChord(window, NSEventModifierFlagOption, 19, @"ë", @"é");
      break;
    case 2:
      fixtureChord(window, NSEventModifierFlagCommand | NSEventModifierFlagShift, 16, @"Н", @"Н");
      break;
    default: return result;
  }
  napi_get_boolean(env, true, &result);
  return result;
}

// Send one of two fixed key equivalents to this fixture's key window.
// The characters are identical. Only the key code and NumericPad differ.
static napi_value commandFive(napi_env env, napi_callback_info info) {
  napi_value args[1], result;
  size_t argc = 1;
  bool keypad = false;
  NSWindow *window = NSApp.keyWindow;
  if (!window || !NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 1 ||
      napi_get_value_bool(env, args[0], &keypad) != napi_ok) {
    napi_get_boolean(env, false, &result);
    return result;
  }
  NSEventModifierFlags flags = NSEventModifierFlagCommand | (keypad ? NSEventModifierFlagNumericPad : 0);
  fixtureChord(window, flags, keypad ? 87 : 23, @"5", @"5");
  napi_get_boolean(env, true, &result);
  return result;
}

// Electron's synthetic input route creates a WebKeyboardEvent without
// Cocoa editing selectors. Send to this app's own first responder instead.
static napi_value editorArrow(napi_env env, napi_callback_info info) {
  napi_value args[2], result;
  size_t argc = 2;
  bool forward = false, character = false;
  NSWindow *window = NSApp.keyWindow;
  if (!window || !NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc < 1 ||
      napi_get_value_bool(env, args[0], &forward) != napi_ok) {
    napi_get_boolean(env, false, &result);
    return result;
  }
  if (argc == 2) napi_get_value_bool(env, args[1], &character);
  unichar glyph = forward ? NSRightArrowFunctionKey : NSLeftArrowFunctionKey;
  NSString *key = [NSString stringWithCharacters:&glyph length:1];
  NSEventModifierFlags flags = (character ? 0 : NSEventModifierFlagCommand) | NSEventModifierFlagFunction |
                               NSEventModifierFlagNumericPad | (forward ? NSEventModifierFlagShift : 0);
  for (int i=0; i<2; i++) {
    NSEvent *event = [NSEvent keyEventWithType:i ? NSEventTypeKeyUp : NSEventTypeKeyDown
      location:NSZeroPoint modifierFlags:flags timestamp:NSProcessInfo.processInfo.systemUptime
      windowNumber:window.windowNumber context:nil characters:key charactersIgnoringModifiers:key
      isARepeat:NO keyCode:forward ? 124 : 123];
    [NSApp sendEvent:event];
  }
  napi_get_boolean(env, true, &result);
  return result;
}

// Geometry only, in the fixture's own process. Page and window titles
// never enter the diagnostics.
// A magnify event has no public NSEvent constructor. Wrap a local event
// for the fixture's own windows and supply the trackpad fields AppKit reads.
// Player events go through the application monitor, never to the desktop.
@interface ArcTestGesture : NSObject
@property(nonatomic, strong) NSEvent *base;
@property(nonatomic, weak) NSWindow *window;
@property(nonatomic) NSEventType type;
@property(nonatomic) NSEventPhase phase;
@property(nonatomic) NSEventPhase momentumPhase;
@property(nonatomic) CGFloat magnification;
@property(nonatomic) CGFloat scrollingDeltaX;
@end
@implementation ArcTestGesture
- (NSPoint)locationInWindow { return self.base.locationInWindow; }
- (NSEventModifierFlags)modifierFlags { return 0; }
- (NSInteger)windowNumber { return self.window.windowNumber; }
- (NSTimeInterval)timestamp { return self.base.timestamp; }
- (BOOL)hasPreciseScrollingDeltas { return YES; }
- (BOOL)isDirectionInvertedFromDevice { return YES; }
- (CGFloat)scrollingDeltaY { return 0; }
- (id)forwardingTargetForSelector:(SEL)selector { return self.base; }
@end

// Deliver the AppKit gesture to the view under the point. Keep the
// fixture inside its own window, without posting any desktop events.
static napi_value pageMagnify(napi_env env, napi_callback_info info) {
  napi_value args[3], result;
  size_t argc = 3;
  double x, y;
  int32_t step;
  NSWindow *target = NSThread.isMainThread ? NSApp.keyWindow : nil;
  napi_get_boolean(env, false, &result);
  if (!target.isVisible || napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok ||
      argc != 3 || napi_get_value_double(env, args[0], &x) != napi_ok ||
      napi_get_value_double(env, args[1], &y) != napi_ok ||
      napi_get_value_int32(env, args[2], &step) != napi_ok || step < -1 || step > 12)
    return result;
  NSView *view = target.contentView;
  NSPoint point = [view convertPoint:NSMakePoint(x, view.isFlipped ? y : NSHeight(view.bounds)-y) toView:nil];
  NSView *hit = [view hitTest:[view.superview convertPoint:point fromView:nil]];
  if (!hit || hit.window != target) return result;
  @try {
    ArcTestGesture *e = [ArcTestGesture new];
    e.base = [NSEvent otherEventWithType:NSEventTypeApplicationDefined location:point
      modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
      windowNumber:target.windowNumber context:nil subtype:0 data1:0 data2:0];
    e.window = target;
    if (step == -1) {
      e.type = NSEventTypeSmartMagnify;
      [hit smartMagnifyWithEvent:(NSEvent *)e];
    } else {
      e.type = NSEventTypeMagnify;
      e.phase = step == 0 ? NSEventPhaseBegan : step == 12 ? NSEventPhaseEnded : NSEventPhaseChanged;
      e.magnification = step == 0 || step == 12 ? 0 : .1;
      [hit magnifyWithEvent:(NSEvent *)e];
    }
  } @catch (NSException *exception) {
    napi_throw_error(env, NULL, exception.reason.UTF8String);
    return NULL;
  }
  napi_create_string_utf8(env, NSStringFromClass(hit.class).UTF8String, NAPI_AUTO_LENGTH, &result);
  return result;
}

// Resolve the exact video window paired with the fixture's renderer.
// In single-window mode the backing NSPanel is ordered out, with only
// the compositor and mouse target in the movie's content hierarchy.
static BOOL hostsControls(NSWindow *window) {
  NSView *root = window.contentView;
  return [NSStringFromClass(root.class) isEqualToString:@"ArcVideoHost"] &&
      root.subviews.count == 3 &&
      [NSStringFromClass(root.subviews.lastObject.class) isEqualToString:@"WebContentsViewCocoa"];
}
static NSWindow *testInputPanel(NSWindow *player) {
  for (NSWindow *panel in player.childWindows) {
    if (panel.isVisible && [NSStringFromClass(panel.class) isEqualToString:@"ArcVideoInputPanel"] &&
        NSEqualRects(panel.frame,player.frame)) return panel;
  }
  return nil;
}
static NSWindow *testVideoWindow(NSWindow *panel) {
  if (!(panel.styleMask & NSWindowStyleMaskNonactivatingPanel)) return nil;
  if (panel.isVisible) return panel.parentWindow;
  NSWindow *result = nil;
  for (NSWindow *window in NSApp.windows) {
    if (!window.isVisible || (!hostsControls(window) && !testInputPanel(window)) ||
        !NSEqualRects(panel.frame,window.frame)) continue;
    if (result) return nil;
    result = window;
  }
  return result;
}

// Local input only: no synthetic events are posted to another application.
static napi_value playerInput(napi_env env, napi_callback_info info) {
  size_t count = 4;
  napi_value args[4], result;
  napi_get_boolean(env,false,&result);
  int32_t number = 0;
  bool key = false;
  if (!NSThread.isMainThread || napi_get_cb_info(env,info,&count,args,NULL,NULL) != napi_ok ||
      (count != 2 && count != 4) || napi_get_value_int32(env,args[0],&number) != napi_ok ||
      napi_get_value_bool(env,args[1],&key) != napi_ok) return result;
  NSWindow *panel = [NSApp windowWithWindowNumber:number];
  NSWindow *widget = testVideoWindow(panel);
  if (!widget.isVisible || widget.level != NSFloatingWindowLevel ||
      ![NSStringFromClass(widget.class) containsString:@"NativeWidgetMac"]) return result;
  NSWindow *movie = hostsControls(widget) ? widget : (testInputPanel(widget) ?: panel);
  if (!movie.isVisible || movie.level != NSFloatingWindowLevel) return result;
  NSRect frame = movie.contentView.bounds;
  NSPoint center = NSMakePoint(NSMidX(frame),NSMidY(frame));
  if (count == 4) {
    double x, y;
    if (key || napi_get_value_double(env,args[2],&x) != napi_ok ||
        napi_get_value_double(env,args[3],&y) != napi_ok || !isfinite(x) || !isfinite(y)) return result;
    center = NSMakePoint(x,NSMaxY(frame)-y);
    if (!NSPointInRect(center, frame)) return result;
  }
  NSView *hit = [movie.contentView hitTest:center];
  if (!hit || hit.window != movie ||
      ![NSStringFromClass(hit.class) isEqualToString:@"RenderWidgetHostViewCocoa"]) return result;
  if (key) {
    if (!movie.isKeyWindow || movie.firstResponder != hit) return result;
    for (int i=0;i<2;i++) {
      NSEvent *event = [NSEvent keyEventWithType:i ? NSEventTypeKeyUp : NSEventTypeKeyDown
        location:NSZeroPoint modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:movie.windowNumber context:nil characters:@" "
        charactersIgnoringModifiers:@" " isARepeat:NO keyCode:49];
      [NSApp sendEvent:event];
    }
  } else {
    for (int i=0;i<3;i++) {
      NSEvent *event = [NSEvent mouseEventWithType:i == 0 ? NSEventTypeMouseMoved :
          i == 1 ? NSEventTypeLeftMouseDown : NSEventTypeLeftMouseUp
          location:center modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
          windowNumber:movie.windowNumber context:nil eventNumber:i+1 clickCount:1 pressure:i==1?1:0];
      [NSApp sendEvent:event];
    }
  }
  napi_get_boolean(env,true,&result);
  return result;
}

// Issue a full, slow gesture in the test document. Each delta would disappear
// if rounded before the next magnification. A cancelled event can carry a
// final spurious delta and must only end the gesture.
static napi_value documentPinch(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value input, result;
  napi_get_boolean(env, false, &result);
  int32_t number = 0;
  if (!NSThread.isMainThread || napi_get_cb_info(env, info, &count, &input, NULL, NULL) != napi_ok ||
      count != 1 || napi_get_value_int32(env, input, &number) != napi_ok || number <= 0) return result;
  NSWindow *target = [NSApp windowWithWindowNumber:number];
  if (!target.isVisible || ![target.title isEqualToString:@"Picture in Picture"]) return result;
  @try {
    const NSPoint point = NSMakePoint(NSWidth(target.frame)*.5, (NSHeight(target.frame)-32)*.5);
    for (int step=0; step<=25; step++) {
      ArcTestGesture *e = [ArcTestGesture new];
      e.base = [NSEvent otherEventWithType:NSEventTypeApplicationDefined location:point
        modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:number context:nil subtype:0 data1:0 data2:0];
      e.window = target;
      e.type = NSEventTypeMagnify;
      e.phase = step == 0 ? NSEventPhaseBegan : step == 25 ? NSEventPhaseCancelled : NSEventPhaseChanged;
      e.magnification = step == 0 ? 0 : step == 25 ? .5 : .001;
      [NSApp sendEvent:(NSEvent *)e];
    }
  } @catch (NSException *exception) {
    napi_throw_error(env, NULL, exception.reason.UTF8String);
    return NULL;
  }
  napi_get_boolean(env, true, &result);
  return result;
}

static napi_value videoPinch(napi_env env, napi_callback_info info) {
  size_t count = 2;
  napi_value args[2], result;
  napi_get_boolean(env, false, &result);
  int32_t number = 0;
  double delta = 0;
  if (!NSThread.isMainThread || napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok ||
      count != 2 || napi_get_value_int32(env, args[0], &number) != napi_ok ||
      napi_get_value_double(env, args[1], &delta) != napi_ok || !isfinite(delta) || fabs(delta) > .5) return result;
  NSWindow *child = [NSApp windowWithWindowNumber:number];
  NSWindow *video = testVideoWindow(child);
  if (!video.isVisible ||
      ![NSStringFromClass(video.class) containsString:@"NativeWidgetMac"]) return result;
  // A scroll can start before macOS recognizes the pinch. Neither its
  // final delta nor the later momentum should throw the resized window.
  @try {
    for (int step=0; step<6; step++) {
      NSWindow *target = step == 2 || !child.isVisible ? video : child;
      NSPoint point = NSMakePoint(NSWidth(target.frame)*.4, NSHeight(target.frame)*.7);
      ArcTestGesture *e = [ArcTestGesture new];
      e.base = [NSEvent otherEventWithType:NSEventTypeApplicationDefined location:point
        modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:target.windowNumber context:nil subtype:0 data1:0 data2:0];
      e.window = target;
      e.type = step >= 1 && step <= 3 ? NSEventTypeMagnify : NSEventTypeScrollWheel;
      e.phase = step < 2 ? NSEventPhaseBegan : step == 2 ? NSEventPhaseChanged :
                  step == 5 ? NSEventPhaseNone : NSEventPhaseEnded;
      if (step == 2) e.magnification = delta;
      if (step == 5) { e.momentumPhase = NSEventPhaseBegan; e.scrollingDeltaX = -120; }
      [NSApp sendEvent:(NSEvent *)e];
    }
  } @catch (NSException *exception) {
    napi_throw_error(env, NULL, exception.reason.UTF8String);
    return NULL;
  }
  napi_get_boolean(env, true, &result);
  return result;
}

// Reproduce a delayed opacity tick on the test video's native parent.
// The controls must already be attached. Leave the visible window as found.
static napi_value lateVideoFade(napi_env env, napi_callback_info info) {
  napi_value input, result;
  napi_get_null(env, &result);
  size_t argc = 1;
  int32_t number = 0;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, &input, NULL, NULL) != napi_ok || argc != 1 ||
      napi_get_value_int32(env, input, &number) != napi_ok || number <= 0) return result;
  NSWindow *child = [NSApp windowWithWindowNumber:number];
  NSWindow *win = testVideoWindow(child);
  if (!win.isVisible || win.parentWindow ||
      win.level != NSFloatingWindowLevel ||
      ![NSStringFromClass(win.class) containsString:@"NativeWidgetMac"]) return result;
  CGFloat prior = win.alphaValue;
  win.alphaValue = 0;
  CGFloat hidden = win.alphaValue;
  win.alphaValue = 0.08711384236812592;
  CGFloat visible = win.alphaValue;
  win.alphaValue = prior;
  napi_value value;
  napi_create_array_with_length(env, 2, &result);
  napi_create_double(env, hidden, &value);
  napi_set_element(env, result, 0, value);
  napi_create_double(env, visible, &value);
  napi_set_element(env, result, 1, value);
  return result;
}

static napi_value videoFrames(napi_env env, napi_callback_info info) {
  NSMutableArray *result = [NSMutableArray array];
  for (NSWindow *win in NSApp.windows) {
    if ((!win.isVisible && !(win.styleMask & NSWindowStyleMaskNonactivatingPanel)) ||
        win.frame.size.width < 50 || win.frame.size.height < 25) continue;
    [result addObject:@{@"kind": NSStringFromClass(win.class), @"level": @(win.level),
        @"occluded": @((BOOL)!(win.occlusionState & NSWindowOcclusionStateVisible)),
        @"visible": @(win.isVisible), @"hosted": @(hostsControls(win)),
        @"key": @(win.isKeyWindow), @"main": @(win.isMainWindow),
        // NSApp.isActive includes a nonactivating panel while it owns
        // keyboard input. Check which process is actually in front.
        @"active": @(NSRunningApplication.currentApplication.isActive),
        @"role": [(id<NSAccessibility>)win accessibilitySubrole] ?: @"",
        @"id": @(win.windowNumber), @"parent": @(win.parentWindow.windowNumber),
        @"nonactivating": @((BOOL)((win.styleMask & NSWindowStyleMaskNonactivatingPanel) != 0)),
        @"shadow": @(win.hasShadow), @"alpha": @(win.alphaValue), @"width": @(win.frame.size.width), @"height": @(win.frame.size.height),
        @"x": @(win.frame.origin.x), @"y": @(win.frame.origin.y)}];
  }
  NSData *data = [NSJSONSerialization dataWithJSONObject:result options:0 error:NULL];
  napi_value value;
  napi_create_string_utf8(env, (const char *)data.bytes, data.length, &value);
  return value;
}

// Only exercise the standard button hit by the expected point in our
// own active test window. No desktop-wide mouse movement or input.
static napi_value clickCloseLight(napi_env env, napi_callback_info info) {
  napi_value inputs[2], result;
  napi_get_boolean(env, false, &result);
  size_t argc = 2;
  int32_t number = 0;
  bool library = false;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, inputs, NULL, NULL) != napi_ok || argc != 2 ||
      napi_get_value_int32(env, inputs[0], &number) != napi_ok || number < 1 ||
      napi_get_value_bool(env, inputs[1], &library) != napi_ok) return result;
  NSWindow *win = [NSApp windowWithWindowNumber:number];
  if (win != NSApp.keyWindow || !win.isVisible || win.isMiniaturized || win.attachedSheet ||
      ![NSStringFromClass(win.class) isEqualToString:@"ElectronNSWindow"]) return result;
  NSButton *button = [win standardWindowButton:NSWindowCloseButton];
  if (button.window != win || !button.enabled || button.hidden) return result;
  // Probe below the center in the Library, where the parent title bar can end.
  NSPoint point = NSMakePoint(library ? 23 : 20, NSHeight(win.frame) - (library ? 32 : 24));
  NSView *root = win.contentView;
  while (root.superview) root = root.superview;
  NSView *hit = [root hitTest:point];
  if (hit != button && ![hit isDescendantOf:button]) return result;
  [button performClick:nil];
  napi_get_boolean(env, true, &result);
  return result;
}

// Ask the root view which objects would handle a click at the center
// and four points inside each quiet window button. Do not send clicks
// to the desktop or invoke actions on unrelated windows.
static napi_value windowButtonTargets(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value args[1], result;
  napi_get_undefined(env, &result);
  int32_t number = 0;
  if (!NSThread.isMainThread || napi_get_cb_info(env,info,&count,args,NULL,NULL) != napi_ok ||
      count != 1 || napi_get_value_int32(env,args[0],&number) != napi_ok) return result;
  NSWindow *win = [NSApp windowWithWindowNumber:number];
  if (!win.isVisible || !win.isKeyWindow ||
      ![NSStringFromClass(win.class) isEqualToString:@"ElectronNSWindow"]) return result;
  NSView *root = win.contentView;
  while (root.superview) root = root.superview;
  NSWindowButton kind[] = {NSWindowCloseButton,NSWindowMiniaturizeButton,NSWindowZoomButton};
  NSPoint offsets[] = {{0,0},{-4,0},{4,0},{0,-4},{0,4}};
  NSMutableArray *values = [NSMutableArray array];
  for (int i=0;i<3;i++) {
    NSButton *button = [win standardWindowButton:kind[i]];
    if (!button || button.window != win || !button.enabled || button.hidden) return result;
    NSPoint center = [button convertPoint:NSMakePoint(NSMidX(button.bounds),NSMidY(button.bounds))
                                  toView:nil];
    NSMutableArray *targets = [NSMutableArray array];
    for (int j=0;j<5;j++) {
      NSPoint point = NSMakePoint(center.x+offsets[j].x,center.y+offsets[j].y);
      NSView *hit = [root hitTest:point];
      [targets addObject:hit == button || [hit isDescendantOf:button] ? @"button" :
          (hit ? NSStringFromClass(hit.class) : @"none")];
    }
    [values addObject:@{@"x": @(center.x), @"y": @(NSHeight(win.frame)-center.y),
        @"opacity": @(button.alphaValue), @"hits": targets}];
  }
  NSData *data = [NSJSONSerialization dataWithJSONObject:values options:0 error:NULL];
  napi_create_string_utf8(env, (const char *)data.bytes, data.length, &result);
  return result;
}

// Inspect the installed Spaces submenu in this test process. Electron
// disables AppKit auto-validation and applies the current model in the
// menuNeedsUpdate: callback that AppKit sends before showing a menu.
static napi_value spaceProbe(napi_env env, napi_callback_info info) {
  NSMenu *menu = [NSApp.mainMenu itemWithTitle:@"Spaces"].submenu;
  id<NSMenuDelegate> delegate = menu.delegate;
  if ([delegate respondsToSelector:@selector(menuNeedsUpdate:)])
    [delegate menuNeedsUpdate:menu];
  else
    [menu update];
  NSMutableArray *rows = [NSMutableArray array];
  for (NSMenuItem *item in menu.itemArray) {
    if (item.isHidden) continue;
    [rows addObject:@{
      @"label": item.isSeparatorItem ? @"|" : item.title ?: @"",
      @"key": item.keyEquivalent ?: @"",
      @"control": @((BOOL)((item.keyEquivalentModifierMask & NSEventModifierFlagControl) != 0)),
      @"width": @(item.image.size.width),
      @"height": @(item.image.size.height),
      @"checked": @((BOOL)(item.state == NSControlStateValueOn)),
    }];
  }
  NSData *bytes = [NSJSONSerialization dataWithJSONObject:rows options:0 error:NULL];
  napi_value value;
  napi_create_string_utf8(env, (const char *)bytes.bytes, bytes.length, &value);
  return value;
}

// Inspect the actual installed items and dispatch only the test's fixed
// case transformation, to the fixture's own key window.
static napi_value editProbe(napi_env env, napi_callback_info info) {
  size_t count = 2;
  napi_value args[2], value;
  bool perform = false;
  int32_t row = 0;
  if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok) {
    if (count > 0) napi_get_value_bool(env, args[0], &perform);
    if (count > 1) napi_get_value_int32(env, args[1], &row);
  }
  NSMenu *edit = [NSApp.mainMenu itemWithTitle:@"Edit"].submenu;
  NSMenu *cases = [edit itemWithTitle:@"Transformations"].submenu;
  NSMenu *font = [[edit itemWithTitle:@"Format"].submenu itemWithTitle:@"Font"].submenu;
  NSMenu *spell = [edit itemWithTitle:@"Spelling and Grammar"].submenu;
  NSMenuItem *upper = [cases itemWithTitle:@"Make Upper Case"];
  NSMenuItem *bold = [font itemWithTitle:@"Bold"];
  NSMenuItem *italic = [font itemWithTitle:@"Italic"];
  BOOL connected = NSApp.keyWindow != nil && cases.autoenablesItems &&
    [NSStringFromSelector(upper.action) isEqualToString:@"uppercaseWord:"] &&
    [[spell itemWithTitle:@"Show Spelling and Grammar"].keyEquivalent isEqualToString:@":"] &&
    bold.tag == NSBoldFontMask && italic.tag == NSItalicFontMask &&
    bold.target == NSFontManager.sharedFontManager && italic.target == NSFontManager.sharedFontManager;
  int32_t state = -1;
  NSRange range = NSMakeRange(NSNotFound, 0);
  id target = nil;
  if (connected && row >= 0 && row < 3 && row < cases.numberOfItems) {
    [cases update];
    NSMenuItem *item = [cases itemAtIndex:row];
    state = 0;
    if (item.enabled) {
      // Chromium 156 validates these commands as soon as it knows the
      // field type. The selected range arrives in a second renderer
      // update. Dispatching on "enabled" alone can transform an empty range.
      target = [NSApp targetForAction:item.action to:item.target from:item];
      if (!target) state = -2;
      else if (![target respondsToSelector:@selector(selectedRange)]) state = -3;
      else {
        range = [(id<NSTextInputClient>)target selectedRange];
        if (range.location != NSNotFound && range.length == 4) {
          state = 1;
          if (perform) [cases performActionForItemAtIndex:row];
        } else state = -4;
      }
    }
  }
  // Only the synthetic fixture's range and responder class, never content.
  NSMenu *application = NSApp.mainMenu.itemArray.firstObject.submenu;
  NSMenuItem *makeDefault = [application itemWithTitle:@"Set as Default Browser"];
  NSDictionary *sample = @{
    // Only check registration. Do not enumerate or launch user Services.
    @"hasServicesItem": [application itemWithTitle:@"Services"] ? @YES : @NO,
    @"hasServicesChild": [application itemWithTitle:@"Services"].submenu ? @YES : @NO,
    @"attached": (application != nil && [application itemWithTitle:@"Services"].submenu.supermenu == application) ? @YES : @NO,
    @"hasRegisteredMenu": NSApp.servicesMenu ? @YES : @NO,
    @"services": (application != nil && NSApp.servicesMenu.supermenu == application) ? @YES : @NO,
    @"registered": (NSApp.servicesMenu != nil &&
      [application itemWithTitle:@"Services"].submenu == NSApp.servicesMenu) ? @YES : @NO,
    @"heart": makeDefault.keyEquivalent ?: @"",
    @"command": (makeDefault.keyEquivalentModifierMask & NSEventModifierFlagCommand) ? @YES : @NO,
    @"state": @(state),
    @"start": @(range.location == NSNotFound ? -1 : (NSInteger)range.location),
    @"length": @(range.length),
    @"responder": NSStringFromClass(NSApp.keyWindow.firstResponder.class) ?: @"",
    @"target": NSStringFromClass([target class]) ?: @"",
  };
  NSData *encoded = [NSJSONSerialization dataWithJSONObject:sample options:0 error:NULL];
  napi_create_string_utf8(env, (const char *)encoded.bytes, encoded.length, &value);
  return value;
}

static id signInObservation;
static const char *endedWhileVisible = "null";

// Only the synthetic document's AppKit response field in this test
// process. No production code exposes a reader or a way to send a key.
static napi_value pageQuestion(napi_env env, napi_callback_info info) {
  napi_value args[3], result;
  napi_get_null(env, &result);
  size_t count = 3, size;
  void *buffer = NULL, *handle = NULL;
  char command[24] = {0}, text[256] = {0};
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 3 ||
      napi_get_buffer_info(env, args[2], &buffer, &size) != napi_ok ||
      !buffer || size != sizeof(handle) ||
      napi_get_value_string_utf8(env, args[0], command, sizeof command, NULL) != napi_ok ||
      napi_get_value_string_utf8(env, args[1], text, sizeof text, NULL) != napi_ok) return result;
  if (strcmp(command, "fieldEnded") == 0) {
    napi_create_string_utf8(env, endedWhileVisible, NAPI_AUTO_LENGTH, &result);
    return result;
  }
  // Locate the sheet through the tested parent, even during activation.
  // Report its key status separately so loss of keyboard focus fails the
  // assertion without making a still-visible modal impossible to dismiss.
  memcpy(&handle, buffer, sizeof(handle));
  NSWindow *sheet = nil;
  for (NSWindow *window in NSApp.windows) {
    if (handle && (__bridge void *)window.contentView == handle) {
      sheet = window.attachedSheet;
      break;
    }
  }
  if (!sheet.sheetParent || !sheet.visible || !sheet.contentView) return result;
  NSTextField *field = nil, *username = nil, *password = nil;
  BOOL signIn = [sheet.identifier isEqualToString:@"ArcHttpAuthPanel"];
  NSButton *accept = nil, *cancel = nil, *quiet = nil, *saved = nil;
  NSMutableArray<NSString *> *labels = [NSMutableArray array];
  NSMutableArray<NSView *> *views = [NSMutableArray arrayWithObject:sheet.contentView];
  while (views.count) {
    NSView *view = views.lastObject;
    [views removeLastObject];
    if (view.hidden) continue;
    if ([view isKindOfClass:NSButton.class]) {
      NSButton *button = (NSButton *)view;
      if ([button.title isEqualToString:signIn ? @"Sign In" : @"OK"]) accept = button;
      if (signIn && [button.identifier isEqualToString:@"ArcChooseLogin"]) saved = button;
      if ([button.title isEqualToString:@"Cancel"]) cancel = button;
      if ([button.title isEqualToString:@"Prevent this page from asking again"]) quiet = button;
    } else if ([view isKindOfClass:NSTextField.class]) {
      NSTextField *item = (NSTextField *)view;
      if (signIn && [item.identifier isEqualToString:@"ArcHttpUsername"]) username = item;
      else if (signIn && [item.identifier isEqualToString:@"ArcHttpPassword"]) password = item;
      else if (!signIn && [item.identifier isEqualToString:@"ArcSiteResponse"]) field = item;
      else if (!item.editable && item.stringValue.length) [labels addObject:item.stringValue];
    } else if ([view isKindOfClass:NSTextView.class] && !((NSTextView *)view).editable)
      [labels addObject:((NSTextView *)view).string];
    [views addObjectsFromArray:view.subviews];
  }
  if (!accept || (field && !cancel)) return result;
  // Check only the type, focus and empty state of the synthetic sign-in
  // controls. Never return their text or selection to the test process.
  NSText *editor = signIn ? (username.currentEditor ?: password.currentEditor) : field.currentEditor;
  NSRange range = editor && !signIn ? editor.selectedRange : NSMakeRange(0, 0);
  NSDictionary *sample = @{
    // C comparisons box as NSNumber integers on Intel. The fixture
    // reports JSON booleans for both architectures.
    @"labels": labels, @"repeat": quiet ? @YES : @NO,
    @"secure": [password isKindOfClass:NSSecureTextField.class] ? @YES : @NO,
    @"saved": saved && saved.enabled ? @YES : @NO,
    @"emptySignIn": signIn && username && password && !username.stringValue.length && !password.stringValue.length ? @YES : @NO,
    @"usernameFocused": username.currentEditor && username.currentEditor == sheet.firstResponder ? @YES : @NO,
    @"passwordFocused": password.currentEditor && password.currentEditor == sheet.firstResponder ? @YES : @NO,
    @"panel": [sheet.identifier isEqualToString:@"ArcQuestionPanel"] ? @YES : @NO,
    @"field": field ? @YES : @NO, @"cancel": cancel ? @YES : @NO,
    @"checked": quiet.state == NSControlStateValueOn ? @YES : @NO,
    @"focused": editor && editor == sheet.firstResponder ? @YES : @NO,
    @"key": sheet.isKeyWindow ? @YES : @NO,
    @"selection": @[@(range.location), @(range.length)],
    @"value": field ? (editor.string ?: field.stringValue) : @"",
    @"window": @(sheet.windowNumber),
    @"height": @(sheet.frame.size.height), @"screenHeight": @(sheet.screen.visibleFrame.size.height)
  };
  NSData *json = [NSJSONSerialization dataWithJSONObject:sample options:0 error:nil];
  if (!json || napi_create_string_utf8(env, json.bytes, json.length, &result) != napi_ok) return result;
  NSString *action = [NSString stringWithUTF8String:command];
  if ([action isEqualToString:@"quiet"]) [quiet performClick:nil];
  if ([action isEqualToString:@"saved"]) [saved performClick:nil];
  if ([action isEqualToString:@"cancel"]) [(cancel ?: accept) performClick:nil];
  if ([action isEqualToString:@"accept"]) [accept performClick:nil];
  if ([action isEqualToString:@"type"] && editor && editor == sheet.firstResponder)
    [(id<NSTextInputClient>)editor insertText:[NSString stringWithUTF8String:text] replacementRange:range];
  BOOL enter = [action isEqualToString:@"enter"];
  BOOL tab = signIn && [action isEqualToString:@"tab"];
  if (enter || tab || [action isEqualToString:@"escape"]) {
    NSString *key = enter ? @"\r" : tab ? @"\t" : @"\e";
    NSEvent *event = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint modifierFlags:0
                            timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:sheet.windowNumber
                            context:nil characters:key charactersIgnoringModifiers:key
                            isARepeat:NO keyCode:enter ? 36 : tab ? 48 : 53];
    if (signIn && !tab && editor && editor == password.currentEditor) {
      // AppKit can run the default button action after sendEvent returns.
      // Observe the field at the end of editing, before the sheet leaves
      // its parent. Retain neither the window nor the text being edited.
      NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
      if (signInObservation) [center removeObserver:signInObservation];
      endedWhileVisible = "null";
      signInObservation = [center addObserverForName:NSControlTextDidEndEditingNotification
                                             object:password queue:nil usingBlock:^(NSNotification *note) {
        NSWindow *owner = ((NSTextField *)note.object).window;
        endedWhileVisible = owner.visible && owner.sheetParent ? "true" : "false";
        [NSNotificationCenter.defaultCenter removeObserver:signInObservation];
        signInObservation = nil;
      }];
    }
    [NSApp sendEvent:event];
  }
  return result;
}

// A synchronous AppKit confirmation runs its own modal loop. Drive just
// the fixture's application panel there, without outside input permission.
static NSDictionary *lastQuestion;
static napi_value browserQuestion(napi_env env, napi_callback_info info) {
  napi_value arg, result;
  napi_get_null(env, &result);
  size_t count = 1;
  char command[120] = {0};
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, &arg, NULL, NULL) != napi_ok) return result;
  if (!count) {
    if (!lastQuestion) return result;
    NSData *encoded = [NSJSONSerialization dataWithJSONObject:lastQuestion options:0 error:nil];
    if (encoded) napi_create_string_utf8(env, encoded.bytes, encoded.length, &result);
    return result;
  }
  if (napi_get_value_string_utf8(env, arg, command, sizeof command, NULL) != napi_ok) return result;
  NSString *action = [NSString stringWithUTF8String:command];
  lastQuestion = nil;
  __block int attempts = 0;
  NSTimer *timer = [NSTimer timerWithTimeInterval:0.03 repeats:YES block:^(NSTimer *timer) {
    attempts++;
    NSWindow *sheet = nil;
    for (NSWindow *candidate in NSApp.windows) {
      if (candidate.isVisible && [candidate.identifier isEqualToString:@"ArcBrowserMessage"]) {
        sheet = candidate;
        break;
      }
    }
    if (!sheet || !sheet.isKeyWindow) {
      if (attempts > 150) {
        [timer invalidate];
        if (sheet) [sheet cancelOperation:nil];
      }
      return;
    }
    [timer invalidate];
    NSButton *choice = nil, *checkbox = nil;
    NSString *primary = @"";
    BOOL scroll = NO;
    NSMutableArray *titles = [NSMutableArray array];
    for (NSView *view in sheet.contentView.subviews) {
      if ([view isKindOfClass:NSButton.class]) {
        NSButton *button = (NSButton *)view;
        [titles addObject:button.title];
        if ([button.title isEqualToString:action]) choice = button;
        if ([button.title isEqualToString:@"Don’t ask again"]) checkbox = button;
        if ([button.keyEquivalent isEqualToString:@"\r"]) primary = button.title;
      }
      for (NSView *child in view.subviews)
        if ([child isKindOfClass:NSScrollView.class]) scroll = YES;
    }
    lastQuestion = @{
      @"title": sheet.title, @"buttons": titles, @"primary": primary,
      @"attached": sheet.sheetParent ? @YES : @NO, @"scroll": scroll ? @YES : @NO,
      @"fits": sheet.frame.size.height < sheet.screen.visibleFrame.size.height ? @YES : @NO
    };
    if (checkbox) [checkbox performClick:nil];
    if (choice) [choice performClick:nil];
    else if ([action isEqualToString:@"Return"] || [action isEqualToString:@"Escape"]) {
      BOOL enter = [action isEqualToString:@"Return"];
      NSString *key = enter ? @"\r" : @"\e";
      NSEvent *event = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint modifierFlags:0
                            timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:sheet.windowNumber
                            context:nil characters:key charactersIgnoringModifiers:key
                            isARepeat:NO keyCode:enter ? 36 : 53];
      if (![sheet performKeyEquivalent:event]) [sheet cancelOperation:nil];
    } else [sheet cancelOperation:nil];
  }];
  [NSRunLoop.mainRunLoop addTimer:timer forMode:NSDefaultRunLoopMode];
  [NSRunLoop.mainRunLoop addTimer:timer forMode:NSModalPanelRunLoopMode];
  return result;
}

// Ask only this process's application delegate to continue a synthetic
// web activity. Never publish an activity to another device.
static napi_value webActivity(napi_env env, napi_callback_info info) {
  napi_value arg, result;
  size_t count = 1, bytes = 0;
  char url[2048];
  napi_get_boolean(env, false, &result);
  if (!NSThread.isMainThread || !NSApp.delegate ||
      napi_get_cb_info(env, info, &count, &arg, NULL, NULL) != napi_ok || count != 1 ||
      napi_get_value_string_utf8(env, arg, url, sizeof(url), &bytes) != napi_ok ||
      !bytes || bytes >= sizeof(url) - 1) return result;
  NSURL *page = [NSURL URLWithString:[NSString stringWithUTF8String:url]];
  if (![page.scheme isEqualToString:@"http"] ||
      !([page.host isEqualToString:@"127.0.0.1"] || [page.host isEqualToString:@"localhost"])) return result;
  id<NSApplicationDelegate> app = NSApp.delegate;
  if (![app respondsToSelector:@selector(application:willContinueUserActivityWithType:)] ||
      ![app respondsToSelector:@selector(application:continueUserActivity:restorationHandler:)] ||
      ![app application:NSApp willContinueUserActivityWithType:NSUserActivityTypeBrowsingWeb]) return result;
  NSUserActivity *activity = [[NSUserActivity alloc] initWithActivityType:NSUserActivityTypeBrowsingWeb];
  activity.eligibleForHandoff = NO;
  activity.eligibleForSearch = NO;
  activity.eligibleForPublicIndexing = NO;
  activity.webpageURL = page;
  activity.userInfo = @{@"webpageURL": @"file:///ignored"};
  BOOL accepted = [app application:NSApp continueUserActivity:activity
      restorationHandler:^(NSArray<id<NSUserActivityRestoring>> *objects) {}];
  [activity invalidate];
  napi_get_boolean(env, accepted, &result);
  return result;
}

// Deliver a display notification to this test process. No change to
// system power, the lock screen, or the real displays is involved.
static napi_value displaySleep(napi_env env, napi_callback_info info) {
  napi_value arg, result;
  size_t count = 1;
  bool asleep;
  napi_get_boolean(env, false, &result);
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, &arg, NULL, NULL) != napi_ok || count != 1 ||
      napi_get_value_bool(env, arg, &asleep) != napi_ok) return result;
  NSNotificationName name = asleep ? NSWorkspaceScreensDidSleepNotification
                                   : NSWorkspaceScreensDidWakeNotification;
  [NSWorkspace.sharedWorkspace.notificationCenter postNotificationName:name object:nil];
  napi_get_boolean(env, true, &result);
  return result;
}

// Local mouse move in the test window, including a simulated throw past
// its left edge. Do not move the hardware cursor or post a system event.
static napi_value moveBesideWindow(napi_env env, napi_callback_info info) {
  napi_value args[2], result;
  napi_get_boolean(env, false, &result);
  size_t count = 2;
  double x, y;
  NSWindow *win = NSApp.keyWindow;
  NSView *view = win.contentView;
  if (!NSThread.isMainThread || !view ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 2 ||
      napi_get_value_double(env, args[0], &x) != napi_ok ||
      napi_get_value_double(env, args[1], &y) != napi_ok) return result;
  NSPoint p = [view convertPoint:NSMakePoint(x, view.isFlipped ? y : NSHeight(view.bounds) - y) toView:nil];
  NSEvent *event = [NSEvent mouseEventWithType:NSEventTypeMouseMoved location:p modifierFlags:0
      timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:win.windowNumber
      context:nil eventNumber:1 clickCount:0 pressure:0];
  if (!event || event.window != win) return result;
  [NSApp sendEvent:event];
  napi_get_boolean(env, true, &result);
  return result;
}

// Inspect just the selected fixture window, including while it is behind
// another browser window. No display capture or system window list.
static napi_value surfaceProbe(napi_env env, napi_callback_info info) {
  napi_value input, resultValue;
  napi_get_null(env, &resultValue);
  int32_t number = 0;
  size_t count = 1;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, &input, NULL, NULL) != napi_ok || count != 1 ||
      napi_get_value_int32(env, input, &number) != napi_ok || number <= 0) return resultValue;
  NSWindow *win = [NSApp windowWithWindowNumber:number];
  NSView *root = win.contentView;
  if (!root) return resultValue;
  int32_t effects = 0;
  NSMutableArray *stack = [NSMutableArray arrayWithObject:root];
  while (stack.count) {
    NSView *view = [stack lastObject];
    [stack removeLastObject];
    [stack addObjectsFromArray:view.subviews];
    if (![view isKindOfClass:NSVisualEffectView.class]) continue;
    NSVisualEffectView *effect = (NSVisualEffectView *)view;
    if (effect.material != NSVisualEffectMaterialUnderWindowBackground ||
        effect.blendingMode != NSVisualEffectBlendingModeBehindWindow ||
        [view isHiddenOrHasHiddenAncestor] || view.alphaValue <= 0) continue;
    NSRect frame = [view convertRect:view.bounds toView:root];
    if (!NSContainsRect(frame, root.bounds)) return resultValue;
    ++effects;
  }
  napi_create_int32(env, effects, &resultValue);
  return resultValue;
}

// Inspect the animation installed on this Little Arc panel before show.
// No screenshots or access to another process's windows are necessary.
static napi_value littleMotion(napi_env env, napi_callback_info info) {
  napi_value input, result;
  napi_get_null(env, &result);
  size_t argc = 1, bytes = 0;
  void *buffer = NULL;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, &input, NULL, NULL) != napi_ok || argc != 1 ||
      napi_get_buffer_info(env, input, &buffer, &bytes) != napi_ok ||
      !buffer || bytes != sizeof(void *)) return result;
  void *address = NULL;
  memcpy(&address, buffer, sizeof(address));
  for (NSWindow *window in NSApp.windows) {
    if ((__bridge void *)window.contentView != address ||
        !(window.styleMask & NSWindowStyleMaskNonactivatingPanel)) continue;
    CALayer *layer = window.contentView.layer;
    CAAnimation *animation = [layer animationForKey:@"ArcLittleEntrance"];
    NSArray *samples = @[];
    if ([animation isKindOfClass:CAKeyframeAnimation.class])
      samples = [(CAKeyframeAnimation *)animation values];
    if ([animation isKindOfClass:CABasicAnimation.class]) {
      CABasicAnimation *basic = (CABasicAnimation *)animation;
      samples = @[basic.fromValue, basic.toValue];
    }
    NSMutableArray *widths = [NSMutableArray array];
    for (NSValue *frame in samples) {
      CATransform3D transform = frame.CATransform3DValue;
      if (fabs(transform.m11 - transform.m22) > .00001) return result;
      [widths addObject:@(transform.m11)];
    }
    NSDictionary *trace = @{
      @"width": @(layer.bounds.size.width), @"height": @(layer.bounds.size.height),
      @"duration": @(animation.duration), @"scales": widths,
      @"opacity": @(layer.opacity), @"alpha": @(window.alphaValue),
      @"shadow": @(window.hasShadow), @"opaque": @(window.isOpaque)
    };
    NSData *encoded = [NSJSONSerialization dataWithJSONObject:trace options:0 error:NULL];
    if (encoded) napi_create_string_utf8(env, encoded.bytes, encoded.length, &result);
    return result;
  }
  return result;
}

// Cancel only a print dialog owned by this test process. A system panel
// can block the main loop, so schedule Escape before requesting the print.
static NSDictionary *printFrame;
static NSTimer *printTimer;
static napi_value printDialog(napi_env env, napi_callback_info info) {
  napi_value arg, result;
  napi_get_null(env, &result);
  size_t count = 1;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, &arg, NULL, NULL) != napi_ok) return result;
  if (!count) {
    if (!printFrame || printTimer.valid) return result;
    NSData *value = [NSJSONSerialization dataWithJSONObject:printFrame options:0 error:NULL];
    if (value) napi_create_string_utf8(env, value.bytes, value.length, &result);
    return result;
  }
  int32_t number = 0;
  if (napi_get_value_int32(env, arg, &number) != napi_ok) return result;
  NSWindow *owner = [NSApp windowWithWindowNumber:number];
  if (!owner || !owner.isVisible || !owner.isKeyWindow ||
      owner.attachedSheet || NSApp.modalWindow || printTimer.valid) return result;
  printFrame = nil;
  __block int ticks = 0, shown = 0;
  printTimer = [NSTimer timerWithTimeInterval:0.08 repeats:YES block:^(NSTimer *timer) {
    NSWindow *sheet = owner.attachedSheet ?: NSApp.modalWindow;
    if (sheet && sheet != owner && sheet.isVisible) {
      // Wait for both the panel animation and AppKit handing keyboard
      // focus to the dialog. Still dismiss on failure, so an unattended
      // print panel cannot pin the test process in its modal loop.
      if (++shown >= 12 && (sheet.isKeyWindow || shown >= 60)) {
        if (!printFrame) {
          NSRect content = sheet.contentView.bounds;
          NSScreen *screen = sheet.screen ?: owner.screen;
          printFrame = @{@"width": @(NSWidth(content)), @"height": @(NSHeight(content)),
            @"key": @(sheet.isKeyWindow), @"onscreen": @(NSContainsRect(screen.frame, sheet.frame)),
            @"active": @(NSApp.isActive), @"modal": @(NSApp.modalWindow == sheet),
            @"appeared": @(ticks), @"class": NSStringFromClass(sheet.class),
            @"focus": NSApp.keyWindow ? NSStringFromClass(NSApp.keyWindow.class) : @"none"};
        }
        NSEvent *escape = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint
          modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
          windowNumber:sheet.windowNumber context:nil characters:@"\e"
          charactersIgnoringModifiers:@"\e" isARepeat:NO keyCode:53];
        if (![sheet performKeyEquivalent:escape]) [sheet cancelOperation:nil];
        shown = 0;
      }
    } else if (printFrame) {
      [timer invalidate];
    }
    if (++ticks >= 180) [timer invalidate];
  }];
  [NSRunLoop.mainRunLoop addTimer:printTimer forMode:NSDefaultRunLoopMode];
  [NSRunLoop.mainRunLoop addTimer:printTimer forMode:NSModalPanelRunLoopMode];
  napi_get_boolean(env, true, &result);
  return result;
}

static napi_value init(napi_env env, napi_value exports) {
  napi_value fn;
  napi_create_function(env, "printDialog", NAPI_AUTO_LENGTH, printDialog, NULL, &fn);
  napi_set_named_property(env, exports, "printDialog", fn);
  napi_create_function(env, "littleMotion", NAPI_AUTO_LENGTH, littleMotion, NULL, &fn);
  napi_set_named_property(env, exports, "littleMotion", fn);
  napi_create_function(env, "moveBesideWindow", NAPI_AUTO_LENGTH, moveBesideWindow, NULL, &fn);
  napi_set_named_property(env, exports, "moveBesideWindow", fn);
  napi_create_function(env, "surfaceProbe", NAPI_AUTO_LENGTH, surfaceProbe, NULL, &fn);
  napi_set_named_property(env, exports, "surfaceProbe", fn);
  napi_create_function(env, "displaySleep", NAPI_AUTO_LENGTH, displaySleep, NULL, &fn);
  napi_set_named_property(env, exports, "displaySleep", fn);
  napi_create_function(env, "webActivity", NAPI_AUTO_LENGTH, webActivity, NULL, &fn);
  napi_set_named_property(env, exports, "webActivity", fn);
  napi_create_function(env, "browserQuestion", NAPI_AUTO_LENGTH, browserQuestion, NULL, &fn);
  napi_set_named_property(env, exports, "browserQuestion", fn);
  napi_create_function(env, "pageQuestion", NAPI_AUTO_LENGTH, pageQuestion, NULL, &fn);
  napi_set_named_property(env, exports, "pageQuestion", fn);
  napi_create_function(env, "spaceProbe", NAPI_AUTO_LENGTH, spaceProbe, NULL, &fn);
  napi_set_named_property(env, exports, "spaceProbe", fn);
  napi_create_function(env, "editProbe", NAPI_AUTO_LENGTH, editProbe, NULL, &fn);
  napi_set_named_property(env, exports, "editProbe", fn);
  napi_create_function(env, "clickCloseLight", NAPI_AUTO_LENGTH, clickCloseLight, NULL, &fn);
  napi_set_named_property(env, exports, "clickCloseLight", fn);
  napi_create_function(env, "windowButtonTargets", NAPI_AUTO_LENGTH, windowButtonTargets, NULL, &fn);
  napi_set_named_property(env, exports, "windowButtonTargets", fn);
  napi_create_function(env, "playerInput", NAPI_AUTO_LENGTH, playerInput, NULL, &fn);
  napi_set_named_property(env, exports, "playerInput", fn);
  napi_create_function(env, "videoFrames", NAPI_AUTO_LENGTH, videoFrames, NULL, &fn);
  napi_set_named_property(env, exports, "videoFrames", fn);
  napi_create_function(env, "lateVideoFade", NAPI_AUTO_LENGTH, lateVideoFade, NULL, &fn);
  napi_set_named_property(env, exports, "lateVideoFade", fn);
  napi_create_function(env, "pageMagnify", NAPI_AUTO_LENGTH, pageMagnify, NULL, &fn);
  napi_set_named_property(env, exports, "pageMagnify", fn);
  napi_create_function(env, "documentPinch", NAPI_AUTO_LENGTH, documentPinch, NULL, &fn);
  napi_set_named_property(env, exports, "documentPinch", fn);
  napi_create_function(env, "videoPinch", NAPI_AUTO_LENGTH, videoPinch, NULL, &fn);
  napi_set_named_property(env, exports, "videoPinch", fn);
  napi_create_function(env, "readPage", NAPI_AUTO_LENGTH, readPage, NULL, &fn);
  napi_set_named_property(env, exports, "readPage", fn);
  napi_create_function(env, "setFrontIndex", NAPI_AUTO_LENGTH, setFrontIndex, NULL, &fn);
  napi_set_named_property(env, exports, "setFrontIndex", fn);
  napi_create_function(env, "pageFormat", NAPI_AUTO_LENGTH, pageFormat, NULL, &fn);
  napi_set_named_property(env, exports, "pageFormat", fn);
  napi_create_function(env, "imageSheet", NAPI_AUTO_LENGTH, imageSheet, NULL, &fn);
  napi_set_named_property(env, exports, "imageSheet", fn);
  napi_create_function(env, "headerHover", NAPI_AUTO_LENGTH, headerHover, NULL, &fn);
  napi_set_named_property(env, exports, "headerHover", fn);
  napi_create_function(env, "closeInspector", NAPI_AUTO_LENGTH, closeInspector, NULL, &fn);
  napi_set_named_property(env, exports, "closeInspector", fn);
  napi_create_function(env, "titleHit", NAPI_AUTO_LENGTH, titleHit, NULL, &fn);
  napi_set_named_property(env, exports, "titleHit", fn);
  napi_create_function(env, "titleDoubleClick", NAPI_AUTO_LENGTH, titleDoubleClick, NULL, &fn);
  napi_set_named_property(env, exports, "titleDoubleClick", fn);
  napi_create_function(env, "editorClick", NAPI_AUTO_LENGTH, editorClick, NULL, &fn);
  napi_set_named_property(env, exports, "editorClick", fn);
  napi_create_function(env, "commandFive", NAPI_AUTO_LENGTH, commandFive, NULL, &fn);
  napi_set_named_property(env, exports, "commandFive", fn);
  napi_create_function(env, "extensionKey", NAPI_AUTO_LENGTH, extensionKey, NULL, &fn);
  napi_set_named_property(env, exports, "extensionKey", fn);
  napi_create_function(env, "editorArrow", NAPI_AUTO_LENGTH, editorArrow, NULL, &fn);
  napi_set_named_property(env, exports, "editorArrow", fn);
  return exports;
}
NAPI_MODULE(event_fixture, init)
