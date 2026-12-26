#import <AppKit/AppKit.h>
#include <node_api.h>
#include <string.h>
#include <math.h>

// A CSS backdrop cannot see the adjacent Space or desktop through a
// separate window. Keep a single noninteractive material behind Chromium.
// Its mask follows the same transform as the visible card, including the
// transparent 14 point inset, rather than blurring the entire rectangle.
@interface ArcPaletteMaterial : NSVisualEffectView
@end
@implementation ArcPaletteMaterial
- (NSView *)hitTest:(NSPoint)point { return nil; }
@end

static NSView *paletteRoot(napi_env env, napi_value value) {
  void *bytes = NULL;
  size_t length = 0;
  if (!NSThread.isMainThread ||
      napi_get_buffer_info(env, value, &bytes, &length) != napi_ok ||
      length != sizeof(void *) || !bytes) return nil;
  void *pointer = NULL;
  memcpy(&pointer, bytes, sizeof(pointer));
  for (NSWindow *window in NSApp.windows) {
    NSView *root = window.contentView;
    if (root && (__bridge void *)root == pointer &&
        fabs(root.bounds.size.width - 382) < 1 &&
        fabs(root.bounds.size.height - 534) < 1) return root;
  }
  return nil;
}

static bool material(napi_env env, napi_callback_info info) {
  napi_value args[5];
  size_t count = 5;
  double scale, pivot;
  bool flip, dark;
  if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 5 ||
      napi_get_value_double(env, args[1], &scale) != napi_ok ||
      napi_get_value_double(env, args[2], &pivot) != napi_ok ||
      napi_get_value_bool(env, args[3], &flip) != napi_ok ||
      napi_get_value_bool(env, args[4], &dark) != napi_ok ||
      !isfinite(scale) || !isfinite(pivot) || scale < 0 || scale > 1.05) return false;
  NSView *root = paletteRoot(env, args[0]);
  if (!root) return false;
  ArcPaletteMaterial *glass = nil;
  for (NSView *child in root.subviews) {
    if ([child isKindOfClass:ArcPaletteMaterial.class]) {
      glass = (ArcPaletteMaterial *)child;
      break;
    }
  }
  if (!glass) {
    glass = [[ArcPaletteMaterial alloc] initWithFrame:root.bounds];
    glass.blendingMode = NSVisualEffectBlendingModeBehindWindow;
    glass.state = NSVisualEffectStateActive;
    [root addSubview:glass positioned:NSWindowBelow relativeTo:nil];
  }
  glass.material = dark ? NSVisualEffectMaterialHUDWindow : NSVisualEffectMaterialPopover;
  glass.appearance = [NSAppearance appearanceNamed:dark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
  CGFloat x = 14 + (1 - scale) * (flip ? 353.5 : 1.5);
  CGFloat y = 14 + (1 - scale) * fmin(477, fmax(18, pivot - 14));
  NSRect rect = NSMakeRect(x, y, 355 * scale, 508 * scale);
  glass.maskImage = [NSImage imageWithSize:root.bounds.size flipped:YES drawingHandler:^BOOL(NSRect area) {
    [NSColor.blackColor setFill];
    [[NSBezierPath bezierPathWithRoundedRect:rect xRadius:19 * scale yRadius:19 * scale] fill];
    return YES;
  }];
  glass.alphaValue = fmin(1, scale);
  return true;
}

static napi_value themeMaterial(napi_env env, napi_callback_info info) {
  napi_value result;
  return napi_get_boolean(env, material(env, info), &result) == napi_ok ? result : NULL;
}

bool registerThemeMaterial(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_create_function(env, "themeMaterial", NAPI_AUTO_LENGTH, themeMaterial, NULL, &handler) == napi_ok &&
         napi_set_named_property(env, exports, "themeMaterial", handler) == napi_ok;
}
