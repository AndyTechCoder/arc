// The drag must belong to the current AppKit event and to our own NSView.
// The drag helper uses the original mouse event and never synthesizes input.
#import <AppKit/AppKit.h>
#import <ImageIO/ImageIO.h>
#include <node_api.h>
#include <string.h>

static bool startDrag(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg;
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok || argc != 1 ||
      !NSThread.isMainThread) return false;
  void *bytes = NULL;
  size_t length = 0;
  if (napi_get_buffer_info(env, arg, &bytes, &length) != napi_ok ||
      length != sizeof(void *) || !bytes) return false;

  NSEvent *event = NSApp.currentEvent;
  if (event.type != NSEventTypeLeftMouseDragged || !(NSEvent.pressedMouseButtons & 1) ||
      ![NSCursor.currentCursor isEqual:NSCursor.arrowCursor]) return false;

  void *pointer = NULL;
  memcpy(&pointer, bytes, sizeof(pointer));
  NSView *view = (__bridge NSView *)pointer;
  NSWindow *window = view.window;
  if (!window || event.window != window || !window.isMovable ||
      !window.isKeyWindow || (window.styleMask & NSWindowStyleMaskFullScreen)) return false;
  [window performWindowDragWithEvent:event];
  return true;
}

static napi_value begin(napi_env env, napi_callback_info info) {
  bool accepted = startDrag(env, info);
  napi_value result;
  if (napi_get_boolean(env, accepted, &result) != napi_ok) return NULL;
  return result;
}

// Spaces transitions require a live Dock. An unattended login session
// can have a functioning WindowServer without a Spaces coordinator.
static napi_value hasSpaces(napi_env env, napi_callback_info info) {
  BOOL available = [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.apple.dock"].count > 0;
  napi_value result;
  if (napi_get_boolean(env, available, &result) != napi_ok) return NULL;
  return result;
}

static napi_value arcRunning(napi_env env, napi_callback_info info) {
  BOOL running = [NSRunningApplication runningApplicationsWithBundleIdentifier:@"company.thebrowser.Browser"].count > 0;
  napi_value result;
  if (napi_get_boolean(env, running, &result) != napi_ok) return NULL;
  return result;
}

// Use only configuration-profile values. An ordinary saved preference or
// a copied Arc plist must never turn into an administrator restriction.
static bool managedMaxDisabled(CFStringRef domain) {
  CFStringRef key = CFSTR("arcMaxDisabledByOrgPolicy");
  if (!CFPreferencesAppValueIsForced(key,domain)) return false;
  Boolean valid = false;
  Boolean disabled = CFPreferencesGetAppBooleanValue(key,domain,&valid);
  return valid && disabled;
}

static napi_value maxDisabledByPolicy(napi_env env, napi_callback_info info) {
  bool disabled = managedMaxDisabled(CFSTR("com.andytechcoder.arc-rebuilt")) ||
                  managedMaxDisabled(CFSTR("company.thebrowser.Browser"));
  napi_value result;
  if (napi_get_boolean(env, disabled, &result) != napi_ok) return NULL;
  return result;
}

bool arcHasLiveScroll(void);

static napi_value feedback(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg;
  int32_t kind = 0;
  bool sent = false;
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) == napi_ok && argc == 1 &&
      napi_get_value_int32(env, arg, &kind) == napi_ok && NSThread.isMainThread &&
      NSApp.isActive && NSApp.keyWindow) {
    // The New Space tap needs a physical gesture. Ignore an ordinary
    // wheel and the momentum / settling frames after a trackpad flick.
    NSEvent *event = NSApp.currentEvent;
    bool gesture = event.type == NSEventTypeScrollWheel && event.hasPreciseScrollingDeltas &&
                   event.momentumPhase == NSEventPhaseNone && event.phase != NSEventPhaseNone;
    if (kind == 0 || kind == 1 || (kind == 2 && (gesture || arcHasLiveScroll()))) {
      NSHapticFeedbackPattern pattern = kind == 1 ? NSHapticFeedbackPatternAlignment :
                                                    NSHapticFeedbackPatternGeneric;
      [NSHapticFeedbackManager.defaultPerformer performFeedbackPattern:pattern
                                                       performanceTime:NSHapticFeedbackPerformanceTimeNow];
      sent = true;
    }
  }
  napi_value result;
  if (napi_get_boolean(env, sent, &result) != napi_ok) return NULL;
  return result;
}

// Present Messages or AirDrop with one PNG. The person chooses the
// recipient and sends (or cancels) in the native service.
static napi_value composeImage(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value input[2], result;
  void *bytes = NULL;
  size_t length = 0;
  bool opened = false, airDrop = false;
  if (napi_get_cb_info(env, info, &argc, input, NULL, NULL) == napi_ok &&
      (argc == 1 || (argc == 2 && napi_get_value_bool(env, input[1], &airDrop) == napi_ok)) &&
      NSThread.isMainThread && NSApp.isActive && NSApp.keyWindow &&
      napi_get_buffer_info(env, input[0], &bytes, &length) == napi_ok &&
      length > 8 && length <= 128000000 && bytes) {
    @autoreleasepool {
      NSImage *image = [[NSImage alloc] initWithData:[NSData dataWithBytes:bytes length:length]];
      NSSharingServiceName name = airDrop ? NSSharingServiceNameSendViaAirDrop : NSSharingServiceNameComposeMessage;
      NSSharingService *service = [NSSharingService sharingServiceNamed:name];
      if (image && image.valid && service && [service canPerformWithItems:@[image]]) {
        [service performWithItems:@[image]];
        opened = true;
      }
    }
  }
  if (napi_get_boolean(env, opened, &result) != napi_ok) return NULL;
  return result;
}

// Keep the original encoded pixels on the pasteboard. Inspect the image
// container without rasterizing a second 32 MP canvas on AppKit's thread.
static napi_value copyPortrait(napi_env env, napi_callback_info info) {
  size_t argc = 1, length = 0;
  napi_value input, result;
  void *bytes = NULL;
  BOOL copied = NO;
  if (napi_get_cb_info(env, info, &argc, &input, NULL, NULL) == napi_ok &&
      argc == 1 && NSThread.isMainThread &&
      napi_get_buffer_info(env, input, &bytes, &length) == napi_ok &&
      bytes && length >= 45 && length <= 134217728) {
    @autoreleasepool {
      NSData *data = [NSData dataWithBytes:bytes length:length];
      CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)data, NULL);
      if (source) {
        CFStringRef type = CGImageSourceGetType(source);
        if (type && CFEqual(type, CFSTR("public.png")) &&
            CGImageSourceGetCount(source) == 1 &&
            CGImageSourceGetStatus(source) == kCGImageStatusComplete) {
          NSPasteboardItem *item = [NSPasteboardItem new];
          if ([item setData:data forType:NSPasteboardTypePNG]) {
            NSPasteboard *board = NSPasteboard.generalPasteboard;
            [board clearContents];
            copied = [board writeObjects:@[item]];
          }
        }
        CFRelease(source);
      }
    }
  }
  if (napi_get_boolean(env, copied, &result) != napi_ok) return NULL;
  return result;
}

// Preserve the three-pixels-per-point size in native paste destinations.
// Plain UTF-8 and PNG are also offered for editors without rich paste.
static napi_value copyCard(napi_env env, napi_callback_info info) {
  size_t argc = 2, length = 0;
  napi_value args[2], result;
  bool picture = false;
  void *bytes = NULL;
  BOOL copied = NO;
  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) == napi_ok && argc == 2 &&
      NSThread.isMainThread && napi_get_value_bool(env, args[1], &picture) == napi_ok &&
      napi_get_buffer_info(env, args[0], &bytes, &length) == napi_ok &&
      bytes && length > 0 && length <= (picture ? 12000000 : 65536)) {
    @autoreleasepool {
      NSData *data = [NSData dataWithBytes:bytes length:length];
      NSPasteboardItem *item = [NSPasteboardItem new];
      if (picture) {
        NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithData:data];
        if (rep && rep.pixelsWide == 912 && rep.pixelsHigh <= 10000) {
          rep.size = NSMakeSize(rep.pixelsWide / 3.0, rep.pixelsHigh / 3.0);
          NSData *tiff = rep.TIFFRepresentation;
          if (tiff) [item setData:tiff forType:NSPasteboardTypeTIFF];
          [item setData:data forType:NSPasteboardTypePNG];
        }
      } else {
        NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        if (text.length) {
          NSMutableAttributedString *rich = [[NSMutableAttributedString alloc]
            initWithString:text attributes:@{ NSFontAttributeName:[NSFont systemFontOfSize:13] }];
          NSRange first = [text lineRangeForRange:NSMakeRange(0, 0)];
          [rich addAttribute:NSFontAttributeName value:[NSFont boldSystemFontOfSize:13] range:first];
          NSData *rtfd = [rich dataFromRange:NSMakeRange(0, rich.length)
                          documentAttributes:@{ NSDocumentTypeDocumentAttribute:NSRTFDTextDocumentType }
                                       error:NULL];
          if (rtfd) [item setData:rtfd forType:NSPasteboardTypeRTFD];
          [item setString:text forType:NSPasteboardTypeString];
        }
      }
      if (item.types.count) {
        NSPasteboard *board = NSPasteboard.generalPasteboard;
        [board clearContents];
        copied = [board writeObjects:@[item]];
      }
    }
  }
  if (napi_get_boolean(env, copied, &result) != napi_ok) return NULL;
  return result;
}

napi_value editMenu(napi_env env, napi_callback_info info);
napi_value writingToolsAvailable(napi_env env, napi_callback_info info);
bool registerAppleEvents(napi_env env, napi_value exports);
bool registerScrollPhases(napi_env env, napi_value exports);
bool registerEdge(napi_env env, napi_value exports);
bool registerDesktopPicture(napi_env env, napi_value exports);
bool registerMedia(napi_env env, napi_value exports);
bool registerSymbols(napi_env env, napi_value exports);
bool registerSavePage(napi_env env, napi_value exports);
bool registerSitePrompt(napi_env env, napi_value exports);
bool registerPasteboard(napi_env env, napi_value exports);
bool registerWindowButtons(napi_env env, napi_value exports);
bool registerPageFocus(napi_env env, napi_value exports);
bool registerLittle(napi_env env, napi_value exports);
bool registerThemeMaterial(napi_env env, napi_value exports);
bool registerVideoPicture(napi_env env, napi_value exports);

static napi_value init(napi_env env, napi_value exports) {
  if (!registerPageFocus(env, exports) || !registerPasteboard(env, exports) || !registerSitePrompt(env, exports) || !registerSavePage(env, exports) || !registerWindowButtons(env, exports) || !registerSymbols(env, exports) || !registerLittle(env, exports) || !registerAppleEvents(env, exports) || !registerDesktopPicture(env, exports) ||
      !registerMedia(env, exports) || !registerThemeMaterial(env, exports) || !registerVideoPicture(env, exports) || !registerEdge(env, exports) || !registerScrollPhases(env, exports)) return NULL;
  napi_value handler;
  if (napi_create_function(env, "editMenu", NAPI_AUTO_LENGTH, editMenu, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "editMenu", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "writingToolsAvailable", NAPI_AUTO_LENGTH, writingToolsAvailable, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "writingToolsAvailable", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "maxDisabledByPolicy", NAPI_AUTO_LENGTH, maxDisabledByPolicy, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "maxDisabledByPolicy", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "arcRunning", NAPI_AUTO_LENGTH, arcRunning, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "arcRunning", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "hasSpaces", NAPI_AUTO_LENGTH, hasSpaces, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "hasSpaces", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "begin", NAPI_AUTO_LENGTH, begin, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "begin", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "feedback", NAPI_AUTO_LENGTH, feedback, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "feedback", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "composeImage", NAPI_AUTO_LENGTH, composeImage, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "composeImage", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "copyPortrait", NAPI_AUTO_LENGTH, copyPortrait, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "copyPortrait", handler) != napi_ok) return NULL;
  if (napi_create_function(env, "copyCard", NAPI_AUTO_LENGTH, copyCard, NULL, &handler) != napi_ok ||
      napi_set_named_property(env, exports, "copyCard", handler) != napi_ok) return NULL;
  return exports;
}
NAPI_MODULE(arc_window, init)
