// Little Arc is a non-activating panel at normal window level. Its page
// and controls are sibling native views under the same animated root.
#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#include <node_api.h>
#include <string.h>
#include <math.h>

static NSWindow *littleWindow(napi_env env, napi_value handle) {
  if (!NSThread.isMainThread) return nil;
  size_t length = 0;
  void *bytes = NULL;
  if (napi_get_buffer_info(env, handle, &bytes, &length) != napi_ok ||
      length != sizeof(void *) || !bytes) return nil;
  void *pointer = NULL;
  memcpy(&pointer, bytes, sizeof(pointer));
  if (!pointer) return nil;
  for (NSWindow *window in NSApp.windows) {
    if ((__bridge void *)window.contentView == pointer &&
        (window.styleMask & NSWindowStyleMaskNonactivatingPanel)) return window;
  }
  return nil;
}

static napi_value flag(napi_env env, BOOL value) {
  napi_value result;
  return napi_get_boolean(env, value, &result) == napi_ok ? result : NULL;
}

static napi_value littlePanel(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value arg;
  if (napi_get_cb_info(env, info, &count, &arg, NULL, NULL) != napi_ok || count != 1)
    return flag(env, NO);
  NSWindow *win = littleWindow(env, arg);
  if (!win) return flag(env, NO);

  win.animationBehavior = NSWindowAnimationBehaviorNone;
  // ElectronNSPanel's override adds CanJoinAllSpaces on every assignment,
  // including when setVisibleOnAllWorkspaces(false) is called. Apply the
  // public NSWindow setter to just this panel. Do not replace methods on
  // the class or affect the PiP controls, which should follow the user.
  SEL setter = @selector(setCollectionBehavior:);
  typedef void (*BehaviorSetter)(id, SEL, NSWindowCollectionBehavior);
  BehaviorSetter setBehavior = (BehaviorSetter)[NSWindow instanceMethodForSelector:setter];
  if (!setBehavior) return flag(env, NO);
  NSWindowCollectionBehavior style = win.collectionBehavior;
  style &= ~(NSWindowCollectionBehaviorCanJoinAllSpaces |
             NSWindowCollectionBehaviorMoveToActiveSpace |
             NSWindowCollectionBehaviorFullScreenPrimary |
             NSWindowCollectionBehaviorFullScreenNone);
  setBehavior(win, setter, style | NSWindowCollectionBehaviorFullScreenAuxiliary);
  return flag(env, YES);
}

static napi_value littleEntrance(napi_env env, napi_callback_info info) {
  napi_value args[5];
  size_t count = 5;
  double x, y, scale;
  bool search;
  if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 5 ||
      napi_get_value_bool(env, args[4], &search) != napi_ok ||
      napi_get_value_double(env, args[1], &x) != napi_ok ||
      napi_get_value_double(env, args[2], &y) != napi_ok ||
      napi_get_value_double(env, args[3], &scale) != napi_ok ||
      !isfinite(x) || !isfinite(y) || !isfinite(scale) || scale <= 0 || scale >= 1)
    return flag(env, NO);
  NSWindow *window = littleWindow(env, args[0]);
  CALayer *root = window.contentView.layer;
  // openLittle has already checked both the app setting and the system
  // preference. Electron reads the same NSWorkspace accessibility flag.
  if (!root || window.isVisible) return flag(env, NO);
  CGFloat width = root.bounds.size.width, height = root.bounds.size.height;
  if (x < 0 || y < 0 || x > width || y > height) return flag(env, NO);
  if (!root.superlayer.geometryFlipped) y = height - y;
  // AppKit often places a view layer's anchor at a corner. In either
  // case, the middle of the small, scaled layer belongs at the link.
  CGFloat dx = x - width * (scale / 2 + root.anchorPoint.x * (1 - scale));
  CGFloat dy = y - height * (scale / 2 + root.anchorPoint.y * (1 - scale));
  // Critically damped expansion fitted to the measured widths of Little
  // Arc. Translate and scale together around the link. AppKit keeps one
  // real window frame throughout, including for a live WebContentsView.
  // A shortcut card is almost fully visible when it first appears.
  const NSInteger steps = search ? 12 : 17;
  const double rate = 45.25 / 120.0;
  const double end = 1 - (1 + steps * rate) * exp(-steps * rate);
  NSMutableArray<NSValue *> *frames = [NSMutableArray arrayWithCapacity:steps + 1];
  for (NSInteger i = 0; i <= steps; i++) {
    double u = i * rate;
    double remaining = 1 - (1 - (1 + u) * exp(-u)) / end;
    CGFloat size = 1 - (1 - scale) * remaining;
    CATransform3D position = CATransform3DMakeTranslation(dx * remaining, dy * remaining, 0);
    CATransform3D frame = CATransform3DScale(position, size, size, 1);
    [frames addObject:[NSValue valueWithCATransform3D:CATransform3DConcat(frame, root.transform)]];
  }
  CAKeyframeAnimation *grow = [CAKeyframeAnimation animationWithKeyPath:@"transform"];
  grow.values = frames;
  grow.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionLinear];
  grow.duration = steps / 120.0;
  BOOL shadow = window.hasShadow;
  BOOL opaque = window.opaque;
  NSColor *color = window.backgroundColor;
  window.opaque = NO;
  window.backgroundColor = NSColor.clearColor;
  window.hasShadow = NO;
  __weak NSWindow *weakWindow = window;
  [CATransaction begin];
  [CATransaction setCompletionBlock:^{
    NSWindow *panel = weakWindow;
    if (panel && panel.contentView.layer == root) {
      panel.backgroundColor = color;
      panel.opaque = opaque;
      panel.hasShadow = shadow;
      [panel invalidateShadow];
    }
  }];
  [root addAnimation:grow forKey:@"ArcLittleEntrance"];
  [CATransaction commit];
  return flag(env, YES);
}

// Draw one composed character with the Mac's emoji font in a transparent
// 16 pt menu image. Names are kept out of the drawing and stay searchable.
static napi_value menuEmoji(napi_env env, napi_callback_info info) {
  napi_value arg, result;
  napi_get_undefined(env, &result);
  size_t count = 1, length = 0;
  char text[256];
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, &arg, NULL, NULL) != napi_ok || count != 1 ||
      napi_get_value_string_utf8(env, arg, NULL, 0, &length) != napi_ok ||
      !length || length >= sizeof(text) ||
      napi_get_value_string_utf8(env, arg, text, sizeof(text), NULL) != napi_ok) return result;
  @autoreleasepool {
    NSString *glyph = [[NSString alloc] initWithBytes:text length:length encoding:NSUTF8StringEncoding];
    if (!glyph.length || [glyph rangeOfComposedCharacterSequenceAtIndex:0].length != glyph.length)
      return result;
    NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
        pixelsWide:32 pixelsHigh:32 bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO
        colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
    if (!bitmap) return result;
    NSGraphicsContext *context = [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
    if (!context) return result;
    NSFont *font = [NSFont fontWithName:@"AppleColorEmoji" size:27] ?: [NSFont systemFontOfSize:27];
    NSDictionary *attrs = @{NSFontAttributeName:font};
    NSSize size = [glyph sizeWithAttributes:attrs];
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext = context;
    [[NSColor clearColor] setFill];
    NSRectFillUsingOperation(NSMakeRect(0, 0, 32, 32), NSCompositingOperationCopy);
    [glyph drawAtPoint:NSMakePoint(round(16 - size.width/2), round(16 - size.height/2))
        withAttributes:attrs];
    [NSGraphicsContext restoreGraphicsState];
    NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
    if (png.length) napi_create_buffer_copy(env, png.length, png.bytes, NULL, &result);
  }
  return result;
}

bool registerLittle(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
    {"menuEmoji", NULL, menuEmoji, NULL, NULL, NULL, napi_default, NULL},
    {"littlePanel", NULL, littlePanel, NULL, NULL, NULL, napi_default, NULL},
    {"littleEntrance", NULL, littleEntrance, NULL, NULL, NULL, napi_default, NULL}
  };
  return napi_define_properties(env, exports, sizeof(props)/sizeof(props[0]), props) == napi_ok;
}
