#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#include <node_api.h>
#include <math.h>
#include <string.h>

// The document stays Chromium's first responder. Draw in window points
// above the page, without adding a responder, a window or an AX object.
@interface ArcFocusMark : NSView
@property(nonatomic) NSUInteger ownerID;
@property(nonatomic) NSRect target;
@end

@implementation ArcFocusMark
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
- (BOOL)isAccessibilityElement { return NO; }
- (NSView *)hitTest:(NSPoint)point { return nil; }

- (void)stroke:(CGFloat)offset width:(CGFloat)width color:(NSColor *)color {
  NSRect rect = NSInsetRect(self.target, -offset, -offset);
  CGFloat radius = offset - 4;
  NSBezierPath *path = [NSBezierPath bezierPathWithRoundedRect:rect
                                                       xRadius:radius yRadius:radius];
  [color setStroke];
  path.lineWidth = width;
  [path stroke];
}

- (void)drawRect:(NSRect)dirty {
  NSColor *color = NSColor.keyboardFocusIndicatorColor;
  // Nine outward strokes fall off quadratically. The white edge keeps
  // the colored stroke distinct on a background of the same hue.
  CGFloat peak = MIN(192.0 / 255.0, color.alphaComponent);
  for (int i = 0; i < 9; i++) {
    CGFloat fraction = (9 - i) / 9.0;
    [self stroke:10+i width:1 color:[color colorWithAlphaComponent:peak*fraction*fraction]];
  }
  [self stroke:9 width:2 color:NSColor.whiteColor];
  [self stroke:8 width:2 color:color];
}
@end

static BOOL displayMark(napi_env env, napi_callback_info info) {
  size_t count = 10;
  napi_value args[10];
  void *bytes = NULL;
  size_t length = 0;
  uint32_t owner;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok ||
      (count != 2 && count != 10) ||
      napi_get_buffer_info(env, args[0], &bytes, &length) != napi_ok ||
      !bytes || length != sizeof(void *) ||
      napi_get_value_uint32(env, args[1], &owner) != napi_ok || !owner) return NO;

  void *pointer = NULL;
  memcpy(&pointer, bytes, sizeof(pointer));
  NSView *parent = nil;
  for (NSWindow *win in NSApp.windows) {
    if ((__bridge void *)win.contentView == pointer) {
      parent = win.contentView;
      break;
    }
  }
  if (!parent) return NO;
  ArcFocusMark *old = nil;
  for (NSView *child in parent.subviews) {
    if ([child isKindOfClass:ArcFocusMark.class]) {
      old = (ArcFocusMark *)child;
      break;
    }
  }
  if (count == 2) {
    // A previous tab's expiry must not clear a newer mark.
    if (old.ownerID == owner) [old removeFromSuperview];
    return YES;
  }
  if (!parent.window.isKeyWindow) return NO;
  double box[8];
  for (int i = 0; i < 8; i++) {
    if (napi_get_value_double(env, args[i+2], box+i) != napi_ok ||
        !isfinite(box[i]) || fabs(box[i]) > 65536) return NO;
  }
  if (box[2] <= 0 || box[3] <= 0 || box[6] <= 0 || box[7] <= 0) return NO;
  NSRect page = NSMakeRect(box[0], box[1], box[2], box[3]);
  NSRect node = NSMakeRect(box[0]+box[4], box[1]+box[5], box[6], box[7]);
  NSRect area = NSIntersectionRect(page, NSInsetRect(node, -21, -21));
  if (NSIsEmptyRect(area)) return NO;
  NSRect frame = area;
  if (!parent.isFlipped) frame.origin.y = NSHeight(parent.bounds) - NSMaxY(area);
  BOOL continuing = old && old.ownerID == owner;
  [old removeFromSuperview];
  ArcFocusMark *mark = [[ArcFocusMark alloc] initWithFrame:frame];
  mark.ownerID = owner;
  mark.target = NSOffsetRect(node, -NSMinX(area), -NSMinY(area));
  mark.wantsLayer = YES;
  [parent addSubview:mark positioned:NSWindowAbove relativeTo:nil];
  mark.layer.zPosition = 100;
  mark.needsDisplay = YES;
  CAKeyframeAnimation *fade = [CAKeyframeAnimation animationWithKeyPath:@"opacity"];
  fade.keyTimes = @[@0, @(1.0/17), @(11.0/17), @1];
  fade.values = @[@(continuing ? 1 : 0), @1, @1, @0];
  fade.duration = 1.7;
  fade.fillMode = kCAFillModeForwards;
  fade.removedOnCompletion = NO;
  [mark.layer addAnimation:fade forKey:@"focusOpacity"];
  return YES;
}

static napi_value pageFocus(napi_env env, napi_callback_info info) {
  napi_value result;
  return napi_get_boolean(env, displayMark(env, info), &result) == napi_ok ? result : NULL;
}

bool registerPageFocus(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_create_function(env, "pageFocus", NAPI_AUTO_LENGTH, pageFocus, NULL, &handler) == napi_ok &&
         napi_set_named_property(env, exports, "pageFocus", handler) == napi_ok;
}
