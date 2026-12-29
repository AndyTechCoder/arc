#import <AppKit/AppKit.h>
#include <node_api.h>
#include <string.h>
#include <math.h>

// A CSS backdrop cannot see the adjacent Space or desktop through a
// separate window. Keep one noninteractive material behind Chromium.
// The mask follows the visible card and leaves its margins transparent.
@interface ArcPaletteMaterial : NSVisualEffectView
@end
@implementation ArcPaletteMaterial
- (NSView *)hitTest:(NSPoint)point { return nil; }
@end

static NSView *paletteRoot(napi_env env, napi_value value, CGFloat width, CGFloat height) {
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
        fabs(root.bounds.size.width - width) < 1 &&
        fabs(root.bounds.size.height - height) < 1) return root;
  }
  return nil;
}

static bool paintPanel(NSView *root, NSRect rect, CGFloat radius, double alpha, bool dark) {
  ArcPaletteMaterial *glass = nil;
  for (NSView *child in root.subviews) {
    if ([child isKindOfClass:ArcPaletteMaterial.class]) {
      glass = (ArcPaletteMaterial *)child;
      break;
    }
  }
  if (NSIsEmptyRect(rect)) {
    [glass removeFromSuperview];
    return true;
  }
  if (!glass) {
    glass = [[ArcPaletteMaterial alloc] initWithFrame:root.bounds];
    glass.blendingMode = NSVisualEffectBlendingModeBehindWindow;
    glass.state = NSVisualEffectStateActive;
    [root addSubview:glass positioned:NSWindowBelow relativeTo:nil];
  }
  glass.material = dark ? NSVisualEffectMaterialHUDWindow : NSVisualEffectMaterialPopover;
  glass.appearance = [NSAppearance appearanceNamed:dark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
  glass.maskImage = [NSImage imageWithSize:root.bounds.size flipped:YES drawingHandler:^BOOL(NSRect area) {
    [NSColor.blackColor setFill];
    [[NSBezierPath bezierPathWithRoundedRect:rect xRadius:radius yRadius:radius] fill];
    return YES;
  }];
  glass.alphaValue = alpha;
  return true;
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
  NSView *root = paletteRoot(env, args[0], 382, 534);
  if (!root) return false;
  CGFloat x = 14 + (1 - scale) * (flip ? 353.5 : 1.5);
  CGFloat y = 14 + (1 - scale) * fmin(477, fmax(18, pivot - 14));
  NSRect rect = NSMakeRect(x, y, 355 * scale, 508 * scale);
  return paintPanel(root, rect, 19 * scale, fmin(1, scale), dark);
}

static napi_value themeMaterial(napi_env env, napi_callback_info info) {
  napi_value result;
  return napi_get_boolean(env, material(env, info), &result) == napi_ok ? result : NULL;
}

// Only the Advanced popover extends past the opaque Boost editor. It
// scales from the middle of its top edge in a fixed 250 by 588 pt window.
static bool boostGlass(napi_env env, napi_callback_info info) {
  napi_value args[4];
  size_t count = 4;
  double scale, opacity;
  bool dark;
  if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 4 ||
      napi_get_value_double(env, args[1], &scale) != napi_ok ||
      napi_get_value_double(env, args[2], &opacity) != napi_ok ||
      napi_get_value_bool(env, args[3], &dark) != napi_ok ||
      !isfinite(scale) || !isfinite(opacity) || scale < 0 || scale > 1.05 ||
      opacity < 0 || opacity > 1) return false;
  NSView *root = paletteRoot(env, args[0], 250, 588);
  if (!root) return false;
  NSRect rect = NSMakeRect(125 - 112 * scale, 271, 224 * scale, 206 * scale);
  return paintPanel(root, rect, 20 * scale, opacity, dark);
}

static napi_value boostMaterial(napi_env env, napi_callback_info info) {
  napi_value result;
  return napi_get_boolean(env, boostGlass(env, info), &result) == napi_ok ? result : NULL;
}

bool registerThemeMaterial(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_create_function(env, "themeMaterial", NAPI_AUTO_LENGTH, themeMaterial, NULL, &handler) == napi_ok &&
         napi_set_named_property(env, exports, "themeMaterial", handler) == napi_ok &&
         napi_create_function(env, "boostMaterial", NAPI_AUTO_LENGTH, boostMaterial, NULL, &handler) == napi_ok &&
         napi_set_named_property(env, exports, "boostMaterial", handler) == napi_ok;
}
